import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { ChargesSuspensionService } from '../charges/charges-suspension.service';
import { roundMoney } from '../common/money';
import {
    RELATION_KINDS,
    buildFamilies,
    ecuadorToday,
    guarantorEligibility,
    normalizeRelationship,
    otherOf,
    roleOf,
    suggestNotificationRoutes,
    ageOn,
    type Relationship,
} from './family-relations';
import { buildGuarantorAssignedMessage, buildGuarantorChargedMessage } from './guarantor-message-builder';
import { fullNameSql, greetingNameSql } from '../common/member-name';

interface RelationshipRow { id: string; user_a: string; user_b: string; kind: Relationship['kind']; a_role: string; b_role: string; created_at: Date }

const toRelationship = (row: RelationshipRow) => ({
    id: row.id, userA: row.user_a, userB: row.user_b, kind: row.kind, aRole: row.a_role, bRole: row.b_role, createdAt: row.created_at,
});

interface GroupRow { id: string; name: string; cycle_year: number }

type RelationshipInput = { personId: string; relativeId: string; role: string; inverseRole: string };

interface MemberRow {
    id: string;
    first_name: string;
    greeting_name?: string | null;
    middle_name: string | null;
    last_name: string;
    second_last_name: string | null;
    is_soma: boolean;
    /** Cuenta adicional de otro socio (docs/cuenta-adicional.md). */
    is_extra_account?: boolean;
    fecha_nacimiento: string | null;
    telefono: string | null;
    status: string | null;
    family_head_id: string | null;
    family_head_name: string | null;
    notification_mode: string | null;
    guarantor_id: string | null;
    guarantor_set_at: Date | null;
    joined_at: Date | null;
    prior_cycles: number[] | null;
}

const fullName = (row: { first_name?: string | null; last_name?: string | null }) =>
    `${row.first_name || ''} ${row.last_name || ''}`.replace(/\s+/g, ' ').trim();

/**
 * Familias (parentescos fuera de los grupos) y responsabilidades dentro de cada grupo: a quién
 * le llegan los avisos y quién es el aval de cada socio. Ver docs/familias-y-avales.md.
 */
@Injectable()
export class FamiliesService {
    private readonly logger = new Logger(FamiliesService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly queue: NotificationQueueService,
        private readonly suspension: ChargesSuspensionService,
    ) { }

    // ── Parentescos (panel de Miembros) ─────────────────────────────────────

    catalog() {
        return Object.entries(RELATION_KINDS).map(([kind, def]) => ({ kind, ...def }));
    }

    async listFamilies() {
        const [relationsRes, peopleRes] = await Promise.all([
            this.db.query('SELECT id, user_a, user_b, kind, a_role, b_role, created_at FROM family_relationships ORDER BY created_at'),
            this.db.query(`SELECT id, second_name AS last_name FROM users WHERE NOT is_soma AND (to_jsonb(users) ->> 'account_owner_id') IS NULL`),
        ]);
        const relationships = (relationsRes.rows as RelationshipRow[]).map(toRelationship);
        const families = buildFamilies(relationships, (peopleRes.rows as Array<{ id: string; last_name: string | null }>).map((p) => ({ id: p.id, lastName: p.last_name })));
        return { kinds: this.catalog(), relationships, families };
    }

    async saveRelationship(input: RelationshipInput, actor: string) {
        const [saved] = await this.saveRelationships([input], actor);
        return saved;
    }

    /**
     * Guarda varios parentescos en una sola transacción (el asistente «Agregar familiar»
     * registra, por ejemplo, un hijo con sus dos padres): o se guardan todos o ninguno.
     */
    async saveRelationships(inputs: RelationshipInput[], actor: string) {
        let rels: Relationship[];
        try {
            rels = inputs.map((input) => normalizeRelationship(input.personId, input.relativeId, input.role, input.inverseRole));
        } catch (error) {
            throw new BadRequestException((error as Error).message);
        }
        const ids = [...new Set(rels.flatMap((rel) => [rel.userA, rel.userB]))];
        const peopleRes = await this.db.query(`SELECT id, is_soma, (to_jsonb(users) ->> 'account_owner_id') IS NOT NULL AS is_extra FROM users WHERE id = ANY($1::uuid[])`, [ids]);
        const people = peopleRes.rows as Array<{ id: string; is_soma: boolean; is_extra: boolean }>;
        if (people.length !== ids.length) throw new BadRequestException('Alguna de las personas no está registrada.');
        if (people.some((p) => p.is_soma)) throw new BadRequestException('SOMA no tiene parientes.');
        if (people.some((p) => p.is_extra)) throw new BadRequestException('Una cuenta adicional no tiene parientes: es de su dueño.');
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const saved: ReturnType<typeof toRelationship>[] = [];
            // Un parentesco por par: guardar otra vez el mismo par lo corrige.
            for (const rel of rels) {
                const res = await client.query(
                    `INSERT INTO family_relationships (user_a, user_b, kind, a_role, b_role, created_by)
                     VALUES ($1, $2, $3, $4, $5, $6)
                     ON CONFLICT (LEAST(user_a, user_b), GREATEST(user_a, user_b))
                     DO UPDATE SET user_a = EXCLUDED.user_a, user_b = EXCLUDED.user_b, kind = EXCLUDED.kind,
                                   a_role = EXCLUDED.a_role, b_role = EXCLUDED.b_role, created_by = EXCLUDED.created_by
                     RETURNING id, user_a, user_b, kind, a_role, b_role, created_at`,
                    [rel.userA, rel.userB, rel.kind, rel.aRole, rel.bRole, actor],
                );
                saved.push(toRelationship(res.rows[0] as RelationshipRow));
            }
            await client.query('COMMIT');
            return saved;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async deleteRelationship(id: string) {
        const res = await this.db.query('DELETE FROM family_relationships WHERE id = $1 RETURNING id', [id]);
        if (!res.rows.length) throw new NotFoundException('Ese parentesco ya no existe.');
        return { success: true };
    }

    // ── Responsabilidades dentro de un grupo ─────────────────────────────────

    private async findGroup(slugOrId: string): Promise<GroupRow> {
        const res = await this.db.query('SELECT id, name, cycle_year FROM savings_groups WHERE id::text = $1 OR slug = $1', [slugOrId]);
        const group = res.rows[0] as GroupRow | undefined;
        if (!group) throw new NotFoundException('Grupo no encontrado');
        return group;
    }

    private async loadMembers(group: GroupRow): Promise<MemberRow[]> {
        const res = await this.db.query(
            `SELECT gm.user_id AS id, u.first_name, ${greetingNameSql('u')} AS greeting_name, u.middle_name, u.second_name AS last_name, u.second_last_name,
                    u.is_soma, (to_jsonb(u) ->> 'account_owner_id') IS NOT NULL AS is_extra_account,
                    u.fecha_nacimiento, u.telefono, gm.status, gm.family_head_id,
                    ${fullNameSql('h')} AS family_head_name,
                    gm.notification_mode, gm.guarantor_id, gm.guarantor_set_at, gm.joined_at,
                    COALESCE((SELECT array_agg(DISTINCT g2.cycle_year ORDER BY g2.cycle_year)
                              FROM group_members gm2 JOIN savings_groups g2 ON g2.id = gm2.group_id
                              WHERE gm2.user_id = gm.user_id AND g2.cycle_year < $2), '{}') AS prior_cycles
             FROM group_members gm
             JOIN users u ON u.id = gm.user_id
             LEFT JOIN users h ON h.id = gm.family_head_id
             WHERE gm.group_id = $1
             ORDER BY u.second_name, u.first_name`,
            [group.id, group.cycle_year],
        );
        return res.rows as MemberRow[];
    }

    async getGroupResponsibilities(slugOrId: string) {
        const group = await this.findGroup(slugOrId);
        const members = await this.loadMembers(group);
        const ids = members.map((m) => m.id);
        const relRes = await this.db.query(
            `SELECT id, user_a, user_b, kind, a_role, b_role, created_at FROM family_relationships
             WHERE user_a = ANY($1::uuid[]) AND user_b = ANY($1::uuid[])`,
            [ids],
        );
        const relationships = (relRes.rows as RelationshipRow[]).map(toRelationship);
        const today = ecuadorToday();
        const suggestions = suggestNotificationRoutes(
            members.map((m) => ({
                id: m.id, isSoma: m.is_soma, status: m.status, birthDate: m.fecha_nacimiento,
                familyHeadId: m.family_head_id, hasPhone: !!(m.telefono || '').trim(),
            })),
            relationships,
            today,
        );
        return {
            group: { id: group.id, name: group.name, cycleYear: group.cycle_year },
            members: members.map((m) => ({
                id: m.id,
                firstName: m.first_name,
                middleName: m.middle_name,
                lastName: m.last_name,
                secondLastName: m.second_last_name,
                isSoma: m.is_soma,
                isExtraAccount: m.is_extra_account === true,
                age: ageOn(m.fecha_nacimiento, today),
                hasPhone: !!(m.telefono || '').trim(),
                status: m.status,
                familyHeadId: m.family_head_id,
                familyHeadName: m.family_head_name,
                notificationMode: m.notification_mode,
                guarantorId: m.guarantor_id,
                guarantorSetAt: m.guarantor_set_at,
                priorCycles: (m.prior_cycles || []).map(Number),
                // Una cuenta adicional es de alguien que ya está en el grupo: no necesita aval propio.
                isNew: !m.is_soma && !m.is_extra_account && (m.prior_cycles || []).length === 0,
                canGuarantee: guarantorEligibility({ isSoma: m.is_soma, status: m.status, birthDate: m.fecha_nacimiento, priorCycles: m.prior_cycles || [] }, today),
                relatives: relationships
                    .filter((rel) => rel.userA === m.id || rel.userB === m.id)
                    .map((rel) => {
                        const other = otherOf(rel, m.id)!;
                        // role = lo que el pariente es de este socio («madre»).
                        return { userId: other, role: roleOf(rel, other), relationshipId: rel.id };
                    }),
            })),
            suggestions,
        };
    }

    /** Asigna (o quita, con null) el aval de un socio del grupo. */
    async setGuarantor(slugOrId: string, userId: string, guarantorId: string | null, actor: string) {
        const group = await this.findGroup(slugOrId);
        const members = await this.loadMembers(group);
        const member = members.find((m) => m.id === userId);
        if (!member) throw new BadRequestException('Esa persona no es socia de este grupo.');
        if (member.is_soma) throw new BadRequestException('SOMA no necesita aval: su responsable se cambia en «SOMA como socio».');
        let setAt: Date | null = null;
        if (guarantorId) {
            if (guarantorId === userId) throw new BadRequestException('Un socio no puede ser su propio aval.');
            const guarantor = members.find((m) => m.id === guarantorId);
            if (!guarantor) throw new BadRequestException('El aval debe ser socio de este grupo.');
            const eligibility = guarantorEligibility({ isSoma: guarantor.is_soma, status: guarantor.status, birthDate: guarantor.fecha_nacimiento, priorCycles: guarantor.prior_cycles || [] }, ecuadorToday());
            if (!eligibility.eligible) throw new BadRequestException(`${fullName(guarantor)} no puede avalar: ${eligibility.reasons.join(', ').toLowerCase()}.`);
            if (guarantor.guarantor_id === userId) throw new BadRequestException('Dos socios no pueden avalarse entre sí.');
            if (member.guarantor_id === guarantorId) return { success: true, unchanged: true };
            const res = await this.db.query(
                `UPDATE group_members SET guarantor_id = $1, guarantor_set_at = NOW(), guarantor_set_by = $2
                 WHERE group_id = $3 AND user_id = $4 RETURNING guarantor_set_at`,
                [guarantorId, actor, group.id, userId],
            );
            setAt = (res.rows[0] as { guarantor_set_at: Date }).guarantor_set_at;
            void this.notifyGuarantorAssigned(group, member, guarantor, setAt).catch((error: Error) =>
                this.logger.error(`Aviso al aval falló: ${error.message}`));
        } else {
            await this.db.query(
                `UPDATE group_members SET guarantor_id = NULL, guarantor_set_at = NULL, guarantor_set_by = NULL
                 WHERE group_id = $1 AND user_id = $2`,
                [group.id, userId],
            );
        }
        return { success: true, guarantorSetAt: setAt };
    }

    /**
     * Cobro al aval: cubre la deuda VENCIDA del avalado (con sus multas) primero con su ahorro y
     * luego con el del aval, con tope en ese ahorro. Lo que aún no vence no se cobra: el ahorro
     * del aval no adelanta cuotas futuras. `preview` hace el cálculo exacto sin mover dinero.
     */
    async guarantorCharge(slugOrId: string, userId: string, actor: string, preview: boolean) {
        const group = await this.findGroup(slugOrId);
        const res = await this.db.query(
            `SELECT gm.guarantor_id, u.first_name, u.second_name AS last_name,
                    ${greetingNameSql('g')} AS guarantor_first_name, g.second_name AS guarantor_last_name,
                    ${fullNameSql('u')} AS member_full_name, ${fullNameSql('g')} AS guarantor_full_name
             FROM group_members gm JOIN users u ON u.id = gm.user_id
             LEFT JOIN users g ON g.id = gm.guarantor_id
             WHERE gm.group_id = $1 AND gm.user_id = $2`,
            [group.id, userId],
        );
        const row = res.rows[0] as {
            guarantor_id: string | null; first_name: string; last_name: string; guarantor_first_name: string | null; guarantor_last_name: string | null;
            member_full_name: string | null; guarantor_full_name: string | null;
        } | undefined;
        if (!row) throw new BadRequestException('Esa persona no es socia de este grupo.');
        if (!row.guarantor_id) throw new BadRequestException('Este socio no tiene aval.');
        const guarantorId = row.guarantor_id;
        const result = await this.suspension.settleMemberSavings(
            group.id, userId, undefined, actor, undefined, [userId, guarantorId],
            { targetUserIds: [userId], sourceUserOrder: [userId, guarantorId], onlyOverdue: true, dryRun: preview, snapshotExtra: { guarantorId, kind: 'guarantor_charge' } },
        );
        const fromMember = roundMoney(result.bySourceUser[userId] || 0);
        const fromGuarantor = roundMoney(result.bySourceUser[guarantorId] || 0);
        const summary = {
            guarantorId,
            // Nombres completos para el panel; el WhatsApp al aval usa los cortos (ver abajo).
            guarantorName: row.guarantor_full_name || fullName({ first_name: row.guarantor_first_name, last_name: row.guarantor_last_name }),
            memberName: row.member_full_name || fullName(row),
            debt: roundMoney(result.debtBefore),
            fromMember,
            fromGuarantor,
            stillOwed: roundMoney(Math.max(0, result.debtBefore - result.applied)),
            lentSavings: roundMoney(result.lentSavings),
            actionId: result.actionId,
        };
        if (!preview && result.applied <= 0) throw new ConflictException('No hay deuda que cubrir o no queda ahorro disponible.');
        if (!preview && fromGuarantor > 0 && result.actionId) {
            const forMessage = {
                ...summary,
                guarantorFirstName: row.guarantor_first_name || '',
                memberName: fullName(row),
            };
            void this.notifyGuarantorCharged(group, forMessage, result.actionId).catch((error: Error) =>
                this.logger.error(`Aviso de cobro al aval falló: ${error.message}`));
        }
        return summary;
    }

    // ── WhatsApp ─────────────────────────────────────────────────────────────

    private async send(input: { key: string; groupId: string; userId: string; memberName: string; text: string; subtype: string }) {
        const phoneRes = await this.db.query('SELECT soma_contact_phone($1, $2) AS phone', [input.groupId, input.userId]);
        const phone = (phoneRes.rows[0] as { phone: string | null } | undefined)?.phone;
        if (!phone) return;
        const log = await this.db.query(
            `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
             VALUES ($1, $2, $3, $4, 'custom', $5, $6, 'queued', $7)
             ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
             RETURNING id`,
            [input.groupId, input.userId, input.memberName, phone, input.subtype, input.text, input.key],
        );
        if (!log.rows.length) return;
        await this.queue.enqueue(phone, input.text, async () => { }, { logIds: [(log.rows[0] as { id: string }).id] });
    }

    private async notifyGuarantorAssigned(group: GroupRow, member: MemberRow, guarantor: MemberRow, setAt: Date) {
        await this.send({
            key: `guarantor:${group.id}:${member.id}:${guarantor.id}:${new Date(setAt).toISOString()}`,
            groupId: group.id,
            userId: guarantor.id,
            memberName: fullName(guarantor),
            subtype: 'guarantor_assigned',
            text: buildGuarantorAssignedMessage({ firstName: guarantor.greeting_name || guarantor.first_name, memberName: fullName(member), groupName: group.name }),
        });
    }

    private async notifyGuarantorCharged(group: GroupRow, summary: { guarantorId: string; guarantorName: string; guarantorFirstName: string; memberName: string; fromMember: number; fromGuarantor: number; stillOwed: number }, actionId: string) {
        await this.send({
            key: `guarantor-charge:${actionId}`,
            groupId: group.id,
            userId: summary.guarantorId,
            memberName: summary.guarantorName,
            subtype: 'guarantor_charged',
            text: buildGuarantorChargedMessage({
                firstName: summary.guarantorFirstName,
                memberName: summary.memberName,
                groupName: group.name,
                fromGuarantor: summary.fromGuarantor,
                fromMember: summary.fromMember,
                stillOwed: summary.stillOwed,
            }),
        });
    }
}
