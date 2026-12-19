import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { DatabaseService } from '../database.service';
import { fullNameSql } from '../common/member-name';
import { openGroupSql } from '../groups/group-closed';
import { DeletionRuleError, cedulaHint, cleanDeletionReason, planDeletion, type DeletionAssessment } from './account-deletion';
import { cleanNote } from './profile-rules';

type Row = Record<string, unknown>;
type Queryable = { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

function rule<T>(fn: () => T): T {
    try {
        return fn();
    } catch (error) {
        if (error instanceof DeletionRuleError) throw new BadRequestException(error.message);
        throw error;
    }
}

/** Datos de «Mis finanzas», de hijos a padres (casi todas sus llaves son RESTRICT). */
const PERSONAL_DELETES = [
    `DELETE FROM personal_loan_payments WHERE loan_id IN (SELECT id FROM personal_loans WHERE user_id = $1)`,
    `DELETE FROM personal_obligation_payments WHERE obligation_id IN (SELECT id FROM personal_obligations WHERE user_id = $1)`,
    `DELETE FROM personal_recurrence_history WHERE user_id = $1`,
    `DELETE FROM personal_goal_movements WHERE user_id = $1`,
    `DELETE FROM personal_category_budgets WHERE user_id = $1`,
    `DELETE FROM personal_plans WHERE user_id = $1`,
    `DELETE FROM personal_loans WHERE user_id = $1`,
    `DELETE FROM personal_obligations WHERE user_id = $1`,
    `DELETE FROM personal_recurrences WHERE user_id = $1`,
    `DELETE FROM personal_goals WHERE user_id = $1`,
    `DELETE FROM personal_interest_accruals WHERE user_id = $1`,
    `DELETE FROM personal_reminder_deliveries WHERE user_id = $1`,
    `DELETE FROM personal_group_links WHERE user_id = $1`,
    `DELETE FROM personal_interest_settings WHERE user_id = $1`,
    `DELETE FROM personal_transactions WHERE user_id = $1`,
    `DELETE FROM personal_categories WHERE user_id = $1`,
    `DELETE FROM personal_profiles WHERE user_id = $1`,
];

/**
 * «Eliminar mi cuenta» (docs/eliminar-cuenta.md, exigido por Google Play). El socio la pide
 * desde su perfil; la administración la atiende en Usuarios. Sin historial de dinero se borra
 * la fila; con historial, la cuenta se cierra: se quitan teléfono, correo, fecha de nacimiento,
 * sexo, apodo, avatar, familia, «Mis finanzas», sesiones y celulares, y no vuelve a entrar.
 * Nombre y cédula quedan con los pagos, préstamos y cierres del grupo.
 */
@Injectable()
export class AccountDeletionService {
    constructor(private readonly db: DatabaseService) {}

    // ── Socio ──

    forMember(userId: string) {
        return memberDeletionRequest(this.db, userId);
    }

    async request(userId: string, rawReason: unknown) {
        const reason = rule(() => cleanDeletionReason(rawReason));
        const user = (await this.db.query(
            `SELECT ${fullNameSql('u')} AS full_name, u.cedula, COALESCE(u.is_soma, false) AS is_soma, u.account_owner_id, u.closed_at
             FROM users u WHERE u.id = $1`,
            [userId],
        )).rows[0] as { full_name: string; cedula: string; is_soma: boolean; account_owner_id: string | null; closed_at: Date | null } | undefined;
        if (!user) throw new NotFoundException('No encontramos tu cuenta.');
        if (user.is_soma || user.account_owner_id || user.closed_at) throw new ForbiddenException('Esta cuenta no se puede eliminar desde aquí.');
        try {
            await this.db.query(
                `INSERT INTO account_deletion_requests (user_id, display_name, cedula_hint, reason) VALUES ($1, $2, $3, $4)`,
                [userId, user.full_name, cedulaHint(user.cedula), reason],
            );
        } catch (error) {
            if ((error as { code?: string })?.code === '23505') throw new ConflictException('Ya pediste eliminar tu cuenta. La administración la está revisando.');
            throw error;
        }
        return this.forMember(userId);
    }

    async cancel(userId: string, requestId: string) {
        const res = await this.db.query(
            `UPDATE account_deletion_requests SET status = 'cancelled', resolved_at = NOW(), resolved_by = $2
             WHERE id = $1 AND user_id = $2 AND status = 'pending'`,
            [requestId, userId],
        );
        if (!res.rowCount) throw new NotFoundException('Esa solicitud ya no está pendiente.');
        return this.forMember(userId);
    }

    // ── Administración ──

    async list(status: 'pending' | 'all' = 'pending') {
        const res = await this.db.query(
            `SELECT r.id, r.user_id, r.display_name, r.cedula_hint, r.reason, r.status, r.outcome,
                    r.resolution_note, r.resolved_by, r.resolved_at, r.created_at
             FROM account_deletion_requests r
             WHERE ($1 = 'all' OR r.status = 'pending')
             ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 200`,
            [status],
        );
        return Promise.all((res.rows as Row[]).map(async (r) => {
            const plan = r.status === 'pending' && r.user_id ? planDeletion(await this.assess(this.db, r.user_id as string)) : null;
            return {
                id: r.id as string,
                userId: (r.user_id as string | null) ?? null,
                fullName: r.display_name as string,
                cedulaHint: (r.cedula_hint as string | null) ?? null,
                reason: (r.reason as string | null) ?? null,
                status: r.status as string,
                outcome: (r.outcome as string | null) ?? null,
                resolutionNote: (r.resolution_note as string | null) ?? null,
                resolvedBy: (r.resolved_by as string | null) ?? null,
                resolvedAt: r.resolved_at ? new Date(r.resolved_at as Date).toISOString() : null,
                createdAt: new Date(r.created_at as Date).toISOString(),
                plan,
            };
        }));
    }

    async reject(requestId: string, actor: string, note?: string) {
        const res = await this.db.query(
            `UPDATE account_deletion_requests SET status = 'rejected', resolution_note = $2, resolved_by = $3, resolved_at = NOW()
             WHERE id = $1 AND status = 'pending'`,
            [requestId, cleanNote(note), actor],
        );
        if (!res.rowCount) throw new NotFoundException('Esa solicitud ya no está pendiente.');
        return { success: true };
    }

    /** Atiende la solicitud: borra la cuenta o la cierra, todo en una transacción. */
    async complete(requestId: string, actor: string, note?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const request = (await client.query(
                `SELECT id, user_id FROM account_deletion_requests WHERE id = $1 AND status = 'pending' FOR UPDATE`,
                [requestId],
            )).rows[0] as { id: string; user_id: string | null } | undefined;
            if (!request?.user_id) throw new NotFoundException('Esa solicitud ya no está pendiente.');
            const userId = request.user_id;
            await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
            const plan = planDeletion(await this.assess(client, userId));
            if (plan.blockers.length) throw new ConflictException(plan.blockers.join(' '));

            for (const sql of PERSONAL_DELETES) await client.query(sql, [userId]);
            await client.query('DELETE FROM auth_active_sessions WHERE subject = $1', [userId]);
            await client.query('DELETE FROM auth_device_links WHERE subject = $1', [userId]);
            await client.query('DELETE FROM auth_login_failures WHERE subject = $1', [userId]);
            await client.query('DELETE FROM family_relationships WHERE user_a = $1 OR user_b = $1', [userId]);
            await client.query('UPDATE group_members SET guarantor_id = NULL WHERE guarantor_id = $1', [userId]);
            await client.query(
                `UPDATE profile_change_requests SET status = 'cancelled', resolved_at = NOW(), resolved_by = $2
                 WHERE user_id = $1 AND status = 'pending'`,
                [userId, actor],
            );
            await client.query('DELETE FROM auth_phone_changes WHERE user_id = $1', [userId]);

            if (plan.outcome === 'deleted') {
                // Solo quedan cargos sin dinero (cuotas nunca pagadas) y membresías de ciclos cerrados.
                await client.query('DELETE FROM charges WHERE user_id = $1', [userId]);
                await client.query('DELETE FROM group_members WHERE user_id = $1', [userId]);
                await client.query('DELETE FROM users WHERE id = $1', [userId]);
                await client.query(
                    `UPDATE account_deletion_requests SET display_name = 'Cuenta eliminada', cedula_hint = NULL
                     WHERE user_id IS NULL AND id = $1`,
                    [requestId],
                );
            } else {
                const lockedPassword = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
                await client.query(
                    `UPDATE users SET closed_at = NOW(), telefono = NULL, email = $2, nickname = NULL, avatar = NULL,
                            fecha_nacimiento = NULL, sexo = NULL, password = $3, whatsapp_verified = false,
                            recovery_token = NULL, recovery_expires_at = NULL, updated_at = NOW()
                     WHERE id = $1`,
                    [userId, `cerrada-${userId}@cuenta-cerrada.invalid`, lockedPassword],
                );
            }
            await client.query(
                `UPDATE account_deletion_requests SET status = 'completed', outcome = $2, resolution_note = $3,
                        resolved_by = $4, resolved_at = NOW()
                 WHERE id = $1`,
                [requestId, plan.outcome, cleanNote(note), actor],
            );
            await client.query('COMMIT');
            return { success: true, outcome: plan.outcome };
        } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
        } finally {
            client.release();
        }
    }

    /** Qué tiene la cuenta en el libro y qué la ata a ciclos abiertos. */
    async assess(db: Queryable, userId: string): Promise<DeletionAssessment> {
        // Una tras otra: dentro de la transacción de complete() comparten el mismo cliente.
        const queries: Array<[string, unknown[]]> = [
            [
                `SELECT (
                    EXISTS (SELECT 1 FROM charges c WHERE c.user_id = $1 AND (COALESCE(c.paid_amount, 0) <> 0
                            OR EXISTS (SELECT 1 FROM voucher_allocations va WHERE va.charge_id = c.id)))
                    OR EXISTS (SELECT 1 FROM internal_transfers it WHERE it.from_user_id = $1 OR it.to_user_id = $1)
                    OR EXISTS (SELECT 1 FROM loans l WHERE l.user_id = $1)
                    OR EXISTS (SELECT 1 FROM admin_fee_payout_items ap WHERE ap.user_id = $1)
                    OR EXISTS (SELECT 1 FROM annual_closeout_payouts p WHERE p.user_id = $1 OR p.beneficiary_user_id = $1)
                    OR EXISTS (SELECT 1 FROM annual_closeout_payout_proofs pp WHERE pp.user_id = $1)
                    OR EXISTS (SELECT 1 FROM annual_closeout_agasajo_members am WHERE am.user_id = $1)
                    OR EXISTS (SELECT 1 FROM capital_fundings cf WHERE cf.user_id = $1)
                    OR EXISTS (SELECT 1 FROM extra_savings_withdrawals w WHERE w.user_id = $1)
                    OR EXISTS (SELECT 1 FROM extra_savings_withdrawal_deliveries wd WHERE wd.user_id = $1)
                    OR EXISTS (SELECT 1 FROM liquidity_movement_payments lp WHERE lp.savings_user_id = $1)
                 ) AS has`,
                [userId],
            ],
            [
                `SELECT (EXISTS (SELECT 1 FROM group_members gm WHERE gm.family_head_id = $1 AND gm.user_id <> $1)
                         OR EXISTS (SELECT 1 FROM users x WHERE x.account_owner_id = $1)) AS has`,
                [userId],
            ],
            [
                `SELECT g.name FROM group_members gm JOIN savings_groups g ON g.id = gm.group_id
                 WHERE gm.user_id = $1 AND ${openGroupSql('g')} ORDER BY g.name`,
                [userId],
            ],
            [
                `SELECT DISTINCT ${fullNameSql('u')} AS name
                 FROM group_members gm JOIN savings_groups g ON g.id = gm.group_id JOIN users u ON u.id = gm.user_id
                 WHERE gm.user_id <> $1 AND (gm.family_head_id = $1 OR gm.guarantor_id = $1 OR u.account_owner_id = $1)
                   AND ${openGroupSql('g')}
                 ORDER BY 1`,
                [userId],
            ],
        ];
        const results = [];
        for (const [sql, params] of queries) results.push(await db.query(sql, params));
        const [history, referenced, open, responsibilities] = results;
        return {
            financialHistory: Boolean((history.rows[0] as { has: boolean }).has),
            referencedByOthers: Boolean((referenced.rows[0] as { has: boolean }).has),
            openGroups: (open.rows as Array<{ name: string }>).map((r) => r.name),
            openResponsibilities: (responsibilities.rows as Array<{ name: string }>).map((r) => r.name),
        };
    }
}

/** La solicitud que el perfil muestra: la pendiente, o la última resuelta en 30 días. */
export async function memberDeletionRequest(db: Pick<DatabaseService, 'query'>, userId: string) {
    const res = await db.query(
        `SELECT id, reason, status, outcome, resolution_note, resolved_at, created_at
         FROM account_deletion_requests
         WHERE user_id = $1 AND (status = 'pending' OR resolved_at > NOW() - INTERVAL '30 days')
         ORDER BY created_at DESC LIMIT 1`,
        [userId],
    ).catch((error: unknown) => { if (isMissingSchema(error)) return { rows: [] as Row[] }; throw error; });
    const r = res.rows[0] as Row | undefined;
    return r ? {
        id: r.id as string,
        reason: (r.reason as string | null) ?? null,
        status: r.status as string,
        resolutionNote: (r.resolution_note as string | null) ?? null,
        resolvedAt: r.resolved_at ? new Date(r.resolved_at as Date).toISOString() : null,
        createdAt: new Date(r.created_at as Date).toISOString(),
    } : null;
}

function isMissingSchema(error: unknown): boolean {
    const code = (error as { code?: string })?.code;
    return code === '42P01' || code === '42703';
}
