import { Injectable, Logger, Optional } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import { buildReceiptGroupQuestionMessage, buildWhatsappGroupLinkMessage } from '../messaging/message-catalog';
import { getContextText } from './context-text';
import { chooseGroup, GroupChoiceSource, GroupOption, groupOptionLabel, parseGroupAnswer, parseLinkCommand, PendingCharge } from './group-choice';
import { PhoneMatch, toLocalEcuadorPhone } from './phone-resolution.service';
import { openGroupSql } from '../groups/group-closed';
import { AllocationService } from '../charges/allocation.service';
import { greetingNameSql } from '../common/member-name';

/** Lo que hace falta de un comprobante para decidir su grupo. */
export interface GroupChoiceIntake {
    id: string;
    phone: string;
    caption: string | null;
    received_at: Date;
    chat_jid?: string | null;
    chosen_group_id?: string | null;
    /** De dónde salió chosen_group_id: solo 'answer' (lo eligió el socio) se respeta al reprocesar. */
    group_choice_source?: string | null;
}

// Una pregunta sin respuesta deja de esperar a los 3 días: el comprobante ya está en
// Revisar Pagos y un «1» mucho después probablemente responde otra cosa.
const QUESTION_TTL = '3 days';

/**
 * A qué grupo va un comprobante cuando el teléfono está en más de un grupo
 * (docs/comprobantes-varios-grupos.md): la respuesta del socio a la pregunta de SOMA, el
 * grupo de WhatsApp de donde llegó (vinculado con «vincular <grupo>»), lo que escribió o
 * el grupo donde debe algo ahora (o lo más próximo) y el monto.
 * Si nada alcanza, le pregunta por WhatsApp una sola vez por comprobante.
 */
@Injectable()
export class ReceiptGroupChoiceService {
    private readonly logger = new Logger(ReceiptGroupChoiceService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly notificationQueue: NotificationQueueService,
        @Optional() private readonly adminChannel?: AdminChannelService,
        @Optional() private readonly allocation?: AllocationService,
    ) { }

    static spansGroups(matches: PhoneMatch[]): boolean {
        return new Set(matches.map((m) => m.groupId)).size > 1;
    }

    async options(matches: PhoneMatch[]): Promise<GroupOption[]> {
        const ids = [...new Set(matches.map((m) => m.groupId))];
        const somaRes = await this.db.query('SELECT id FROM users WHERE is_soma');
        const somaId = (somaRes.rows[0] as { id: string } | undefined)?.id;
        const groupsRes = await this.db.query(
            `SELECT g.id, g.name, g.slug, g.cycle_year, NOT ${openGroupSql('g')} AS closed
               FROM savings_groups g WHERE g.id = ANY($1::uuid[]) ORDER BY g.cycle_year, g.name`, [ids]);
        return (groupsRes.rows as Array<{ id: string; name: string; slug: string | null; cycle_year: number; closed: boolean | null }>).map((g) => ({
            groupId: g.id,
            name: g.name,
            slug: g.slug || '',
            cycleYear: Number(g.cycle_year),
            closed: g.closed === true,
            asSoma: !!somaId && matches.some((m) => m.groupId === g.id && (m.userId === somaId || m.dependentUserIds.includes(somaId))),
        }));
    }

    /** Elige el grupo si hay cómo saberlo, y deja anotado de dónde salió. */
    async resolve(intake: GroupChoiceIntake, matches: PhoneMatch[], amount?: number | null, allocationDate?: Date): Promise<{ groupId: string; source: GroupChoiceSource } | null> {
        if (!ReceiptGroupChoiceService.spansGroups(matches)) return null;
        const options = await this.options(matches);
        const chatRes = intake.chat_jid
            ? await this.db.query('SELECT id FROM savings_groups WHERE whatsapp_chat_jid = $1', [intake.chat_jid])
            : null;
        const chatGroupId = (chatRes?.rows[0] as { id: string } | undefined)?.id ?? null;
        const text = await getContextText(this.db, intake.phone, intake.received_at, intake.caption);
        const pendingCharges = await this.pendingCharges(matches);
        // Solo la respuesta del socio es definitiva. Un grupo deducido antes (por lo que debía en
        // ese momento) se vuelve a calcular: caso real del 14 dic 2026, un comprobante llegó antes
        // de que existieran las cuotas del préstamo en el grupo 2026, se dedujo 2027 y «Reintentar»
        // lo volvía a mandar a 2027 aunque ya debía justo ese monto en 2026.
        const answeredGroupId = intake.group_choice_source === 'answer' ? intake.chosen_group_id : null;
        const exactGroupIds = answeredGroupId ? [] : await this.exactGroups(matches, amount, allocationDate ?? new Date(intake.received_at));
        const choice = chooseGroup({
            options, answeredGroupId, chatGroupId, text,
            pendingCharges, receivedAt: new Date(intake.received_at), amount, exactGroupIds,
        });
        if (choice) {
            await this.db.query(
                'UPDATE whatsapp_receipt_intakes SET chosen_group_id = $2, group_choice_source = $3 WHERE id = $1',
                [intake.id, choice.groupId, choice.source]);
        }
        return choice;
    }

    /**
     * Grupos donde el monto se reparte EXACTO y sin ambigüedad entre lo que el remitente debe
     * hoy (vencido o del mes). Un fallo calculando un grupo solo lo deja fuera: nunca decide.
     */
    async exactGroups(matches: PhoneMatch[], amount: number | null | undefined, allocationDate: Date): Promise<string[]> {
        if (!this.allocation || amount === undefined || amount === null || !(amount > 0)) return [];
        const exact: string[] = [];
        for (const match of matches) {
            try {
                const result = await this.allocation.buildAllocation(match.userId, match.groupId, amount, allocationDate);
                if (result.strategy === 'exact_match' && !result.ambiguousExactMatch && result.allocations.length > 0) exact.push(match.groupId);
            } catch (error) {
                this.logger.warn(`No se pudo probar el reparto en el grupo ${match.groupId}: ${String(error)}`);
            }
        }
        return [...new Set(exact)];
    }

    /** Cargos por pagar del remitente (o de quien paga con su teléfono) en cada uno de sus grupos. */
    async pendingCharges(matches: PhoneMatch[]): Promise<PendingCharge[]> {
        const pairs = matches.flatMap((m) => [m.userId, ...m.dependentUserIds].map((userId) => [m.groupId, userId] as const));
        if (!pairs.length) return [];
        const res = await this.db.query(
            `SELECT c.group_id::text AS group_id, c.due_date,
                    GREATEST(c.amount - (COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)), 0) AS pending
               FROM charges c
               JOIN (SELECT DISTINCT * FROM unnest($1::uuid[], $2::uuid[])) AS p(group_id, user_id)
                 ON p.group_id = c.group_id AND p.user_id = c.user_id
              WHERE c.status IN ('pending', 'partial') AND c.due_date IS NOT NULL`,
            [pairs.map(([g]) => g), pairs.map(([, u]) => u)]);
        return (res.rows as Array<{ group_id: string; due_date: Date; pending: string | number }>).map((r) => ({
            groupId: r.group_id, dueDate: new Date(r.due_date), pending: Number(r.pending),
        }));
    }

    /** Le pregunta al socio a qué grupo va el pago. Una sola vez por comprobante. */
    async ask(intake: GroupChoiceIntake, matches: PhoneMatch[], parsed: { amount?: number; transactionId?: string }): Promise<boolean> {
        if (parsed.amount === undefined || !ReceiptGroupChoiceService.spansGroups(matches)) return false;
        const options = await this.options(matches);
        const phone = toLocalEcuadorPhone(intake.phone);
        const inserted = await this.db.query(
            `INSERT INTO receipt_group_questions (intake_id, phone, options) VALUES ($1, $2, $3)
             ON CONFLICT (intake_id) DO NOTHING RETURNING intake_id`,
            [intake.id, phone, JSON.stringify(options)]);
        if (!inserted.rows.length) return false;

        // Se saluda a la persona dueña del teléfono, nunca a «SOMA».
        const personRes = await this.db.query(
            `SELECT ${greetingNameSql('users')} AS first_name FROM users WHERE telefono = $1 AND NOT is_soma ORDER BY created_at LIMIT 1`, [phone]);
        const firstName = (personRes.rows[0] as { first_name?: string } | undefined)?.first_name || 'socio';
        const message = buildReceiptGroupQuestionMessage({
            firstName, amount: parsed.amount, reference: parsed.transactionId || null, options: options.map(groupOptionLabel),
        });
        const owner = matches.find((m) => !options.find((o) => o.groupId === m.groupId)?.asSoma) ?? matches[0];
        const log = await this.db.query(
            `INSERT INTO notification_logs (group_id, user_id, phone, category, subtype, message, status, receipt_key)
             VALUES ($1, $2, $3, 'receipt_status', 'group_question', $4, 'queued', $5)
             ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
            [owner.groupId, owner.userId, intake.phone, message, `group-question:${intake.id}`]);
        if (!log.rows.length) return false;
        await this.notificationQueue.enqueue(intake.phone, message, async () => {}, { priority: 'high', logIds: [(log.rows[0] as { id: string }).id] });
        return true;
    }

    /**
     * Si el texto responde a una pregunta abierta de este teléfono, anota el grupo elegido y
     * devuelve el comprobante a reprocesar. Un texto que no se entiende como respuesta sigue
     * su camino normal (puede ser otra cosa).
     */
    async tryAnswer(rawPhone: string, text: string): Promise<string | null> {
        const res = await this.db.query(
            `SELECT q.intake_id, q.options FROM receipt_group_questions q
             JOIN whatsapp_receipt_intakes i ON i.id = q.intake_id
             WHERE q.phone = $1 AND q.answered_at IS NULL AND q.asked_at > NOW() - $2::interval
               AND i.voucher_id IS NULL AND i.dismissed_at IS NULL
             ORDER BY q.asked_at DESC LIMIT 1`,
            [toLocalEcuadorPhone(rawPhone), QUESTION_TTL]);
        const open = res.rows[0] as { intake_id: string; options: GroupOption[] } | undefined;
        if (!open) return null;
        const groupId = parseGroupAnswer(text, open.options);
        if (!groupId) return null;
        const answered = await this.db.query(
            `UPDATE receipt_group_questions SET answered_at = NOW(), answer_text = $2, chosen_group_id = $3
             WHERE intake_id = $1 AND answered_at IS NULL RETURNING intake_id`,
            [open.intake_id, text.slice(0, 500), groupId]);
        if (!answered.rows.length) return null;
        await this.db.query(
            `UPDATE whatsapp_receipt_intakes SET chosen_group_id = $2, group_choice_source = 'answer' WHERE id = $1`,
            [open.intake_id, groupId]);
        return open.intake_id;
    }

    /**
     * El código único de un grupo de ahorro (p. ej. «SOMA-7K3Q») enviado DENTRO de un grupo de
     * WhatsApp, desde el número de SOMA (`fromMe`) o el del administrador: desde entonces los
     * comprobantes que lleguen por ese chat van a ese grupo. La confirmación le llega al
     * administrador por privado. Cualquier otro remitente o mensaje se ignora (false).
     */
    async tryLinkCommand(rawPhone: string, text: string, chatJid?: string | null, fromMe = false): Promise<boolean> {
        if (!chatJid || !chatJid.endsWith('@g.us')) return false;
        const code = parseLinkCommand(text);
        if (!code) return false;
        const adminPhone = process.env.ADMIN_WHATSAPP_PHONE;
        const fromAdmin = !!adminPhone && toLocalEcuadorPhone(rawPhone) === toLocalEcuadorPhone(adminPhone);
        if (!fromMe && !fromAdmin) return false;

        // El código del canal de administración (docs/canal-de-administracion.md) vincula ese
        // chat como canal; no es el de ningún grupo de ahorro.
        if (await this.adminChannel?.tryLink(code, chatJid)) return true;

        const groupRes = await this.db.query('SELECT id, name FROM savings_groups WHERE link_code = $1', [code]);
        const group = groupRes.rows[0] as { id: string; name: string } | undefined;
        if (group) {
            await this.adminChannel?.releaseChat(chatJid);
            const client = await this.db.getClient();
            try {
                await client.query('BEGIN');
                await client.query('UPDATE savings_groups SET whatsapp_chat_jid = NULL WHERE whatsapp_chat_jid = $1 AND id <> $2', [chatJid, group.id]);
                await client.query('UPDATE savings_groups SET whatsapp_chat_jid = $1 WHERE id = $2', [chatJid, group.id]);
                await client.query('COMMIT');
            } catch (error) {
                await client.query('ROLLBACK');
                throw error;
            } finally {
                client.release();
            }
        }
        this.logger.log(`Código ${code} enviado en un grupo de WhatsApp: ${group ? `vinculado a ${group.id}` : 'no corresponde a ningún grupo'}`);

        // La confirmación va al administrador: su canal o su privado, nunca al grupo de WhatsApp.
        const adminTargetPhone = await adminTarget(this.adminChannel);
        if (adminTargetPhone) {
            const message = buildWhatsappGroupLinkMessage(group ? { groupName: group.name } : { code });
            const log = await this.db.query(
                `INSERT INTO notification_logs (phone, category, subtype, message, status) VALUES ($1, 'custom', 'whatsapp_group_link', $2, 'queued') RETURNING id`,
                [adminTargetPhone, message]);
            await this.notificationQueue.enqueue(adminTargetPhone, message, async () => {}, { priority: 'high', logIds: [(log.rows[0] as { id: string }).id] });
        }
        return true;
    }
}
