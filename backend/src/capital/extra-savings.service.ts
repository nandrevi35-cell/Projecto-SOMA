import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { ChargesService } from '../charges/charges.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { ecuadorEndOfDayUTC, ecuadorYMD } from '../notifications/fine-utils';
import { fromCents, roundMoney, toCents } from '../common/money';
import { CapitalBooksService } from './capital-books.service';
import { rowsOf } from './group-cash';
import { auditActorId } from '../common/audit-actor';
import type { Queryable } from './group-cash';
import { usesCapitalBooks } from './capital-funding';
import {
    buildExtraSavingsDeliveryMessage,
    buildExtraSavingsDepositMessage,
    buildExtraSavingsWithdrawalAdminMessage,
    buildExtraSavingsWithdrawalApprovedMessage,
    buildExtraSavingsWithdrawalRejectedMessage,
} from './extra-savings-message-builder';
import { greetingFields, noticeRecipientsFor } from '../messaging/recipients';
import { fullNameSql } from '../common/member-name';

export interface ExtraSavingsConfig {
    enabled: boolean;
    minDeposit: number;
    /** Último mes (1-12) en que se reciben depósitos. */
    lastDepositMonth: number;
    depositsPaused: boolean;
    /** Día de corte: cuándo se entregan los retiros. */
    cutDay: number;
}

export function extraSavingsConfig(modulesConfig: unknown): ExtraSavingsConfig {
    const config = (modulesConfig ?? {}) as Record<string, Record<string, unknown> | undefined>;
    const es = config.extraSavings ?? {};
    const num = (value: unknown, fallback: number, min: number, max: number) => {
        const n = Number(value);
        return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
    };
    const cutSource = config.fees?.paymentDayOfMonth ?? config.loans?.paymentDayOfMonth;
    return {
        enabled: es.enabled === true,
        minDeposit: num(es.minDeposit, 20, 0.01, 1_000_000),
        lastDepositMonth: Math.trunc(num(es.lastDepositMonth, 11, 1, 12)),
        depositsPaused: es.depositsPaused === true,
        cutDay: Math.trunc(num(cutSource, 15, 1, 31)),
    };
}

/** Próximo día de corte (fin del día en Ecuador) desde `from`, ajustado a meses cortos. */
export function nextCutDate(from: Date, cutDay: number): Date {
    const today = ecuadorYMD(from);
    const clampDay = (y: number, m0: number) => Math.min(cutDay, new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate());
    if (today.day <= clampDay(today.y, today.m)) return ecuadorEndOfDayUTC(today.y, today.m, clampDay(today.y, today.m));
    const y = today.m === 11 ? today.y + 1 : today.y;
    const m0 = (today.m + 1) % 12;
    return ecuadorEndOfDayUTC(y, m0, clampDay(y, m0));
}

interface WithdrawalListRow {
    id: string; user_id: string; requested_amount: number; approved_amount: number | null; status: string;
    reason: string | null; decision_note: string | null; created_at: Date; decided_at: Date | null; closed_at: Date | null;
    delivered: number; name: string;
}
export interface ExtraSavingsDepositInput {
    userId: string;
    amount: number;
    paidAt?: string;
    transactionId?: string;
    bankName?: string;
    notes?: string;
    originName?: string;
    originAccount?: string;
    destinationName?: string;
    destinationAccount?: string;
    receiptDate?: string;
    /** Comprobante de WhatsApp que se resuelve con este depósito. */
    intakeId?: string;
    /** Solo el depósito automático por WhatsApp (vouchers.source = 'auto_applied'). */
    autoApplied?: boolean;
}

interface GroupRow { id: string; name: string; cycle_year: number; capital_books: boolean; modules_config: unknown }
interface WithdrawalRow {
    id: string; group_id: string; user_id: string; requested_amount: string; approved_amount: string | null;
    status: string; reason: string | null;
}

const MEMBER_BLOCKED = ['suspended', 'settled'];

/**
 * Ahorro extra (docs/ahorro-extra.md §2.4–2.5): depósitos y retiros. Un depósito es un cargo
 * `extra_savings` del mes, creado y pagado en la misma transacción con un comprobante normal
 * (ChargesService.applyVoucherWithClient), así hereda la detección de duplicados, la liquidez
 * y las reglas del libro. Un retiro se pide, se aprueba y se entrega en los días de corte.
 */
@Injectable()
export class ExtraSavingsService {
    private readonly logger = new Logger(ExtraSavingsService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly charges: ChargesService,
        private readonly capital: CapitalBooksService,
        private readonly queue: NotificationQueueService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    private async group(q: Queryable, groupId: string, lock = false): Promise<GroupRow> {
        const res = await q.query(
            `SELECT id, name, cycle_year, capital_books, modules_config FROM savings_groups WHERE id = $1${lock ? ' FOR SHARE' : ''}`,
            [groupId],
        );
        const [group] = rowsOf<GroupRow>(res);
        if (!group) throw new NotFoundException('Grupo no encontrado');
        return group;
    }

    private assertCapitalGroup(group: GroupRow) {
        if (!usesCapitalBooks(group.capital_books)) {
            throw new BadRequestException('El ahorro extra necesita las bolsas de capital activadas en el grupo');
        }
        if (!extraSavingsConfig(group.modules_config).enabled) {
            throw new BadRequestException('El ahorro extra no está habilitado en este grupo');
        }
    }

    private async memberStatus(q: Queryable, groupId: string, userId: string): Promise<string | null> {
        const res = await q.query('SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
        const [row] = rowsOf<{ status: string | null }>(res);
        return row ? (row.status ?? 'active') : null;
    }

    /** Saldo de ahorro extra de un socio (libre + prestado), en centavos. */
    private async extraBalanceCents(q: Queryable, groupId: string, userId: string) {
        const books = await this.capital.loadBooks(q, groupId);
        const extra = books.members[userId]?.extra;
        return { free: extra?.free ?? 0, total: (extra?.free ?? 0) + (extra?.lent ?? 0) };
    }

    // ── Ajustes del grupo (modules_config.extraSavings) ──────────────────────

    async getSettings(groupId: string) {
        const group = await this.group(this.db, groupId);
        const es = ((group.modules_config ?? {}) as Record<string, Record<string, unknown> | undefined>).extraSavings ?? {};
        const config = extraSavingsConfig(group.modules_config);
        return {
            supported: usesCapitalBooks(group.capital_books),
            enabled: config.enabled,
            depositsPaused: config.depositsPaused,
            minDeposit: config.minDeposit,
            lastDepositMonth: config.lastDepositMonth,
            cutDay: config.cutDay,
            targetExtraPercent: Number(es.targetExtraPercent ?? 25),
            targetAgasajoPercent: Number(es.targetAgasajoPercent ?? 50),
        };
    }

    async updateSettings(groupId: string, dto: {
        enabled: boolean; depositsPaused: boolean; minDeposit: number; lastDepositMonth: number;
        targetExtraPercent: number; targetAgasajoPercent: number;
    }, actor: string) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            const res = await client.query('SELECT id, cycle_year, capital_books FROM savings_groups WHERE id = $1 FOR UPDATE', [groupId]);
            const [group] = rowsOf<{ id: string; cycle_year: number; capital_books: boolean }>(res);
            if (!group) throw new NotFoundException('Grupo no encontrado');
            if (!usesCapitalBooks(group.capital_books)) {
                throw new BadRequestException('El ahorro extra necesita las bolsas de capital activadas en el grupo');
            }
            const settings = {
                enabled: dto.enabled,
                depositsPaused: dto.depositsPaused,
                minDeposit: roundMoney(dto.minDeposit),
                lastDepositMonth: dto.lastDepositMonth,
                targetExtraPercent: dto.targetExtraPercent,
                targetAgasajoPercent: dto.targetAgasajoPercent,
            };
            await client.query(
                `UPDATE savings_groups
                    SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{extraSavings}', $2::jsonb)
                  WHERE id = $1`,
                [groupId, JSON.stringify(settings)],
            );
            await client.query('COMMIT');
            return { success: true, settings };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // ── Depósitos ────────────────────────────────────────────────────────────

    async registerDeposit(groupId: string, dto: ExtraSavingsDepositInput) {
        const client = await this.db.getPool().connect();
        let result: { voucherId: string; chargeId: string; amount: number; paidAt: Date };
        try {
            await client.query('BEGIN');
            result = await this.registerDepositWithClient(client, groupId, dto);
            await client.query('COMMIT');
        } catch (e) {
            await client.query('ROLLBACK');
            if ((e as { code?: string })?.code === '23505' && String((e as Error)?.message).includes('referencia bancaria')) {
                throw new ConflictException('Esta referencia bancaria ya está registrada.');
            }
            throw e;
        } finally {
            client.release();
        }

        // Con comprobante de WhatsApp, applyVoucherWithClient ya encola la confirmación al
        // socio (receipt_notification_outbox): no se manda un segundo aviso.
        if (!dto.intakeId) {
            void this.notifyDeposit(groupId, dto.userId, result.voucherId, result.amount, result.paidAt).catch((err) =>
                this.logger.error(`No se pudo avisar el depósito ${result.voucherId}`, err));
        }
        return { success: true, voucherId: result.voucherId, chargeId: result.chargeId };
    }

    /**
     * Registra un depósito dentro de la transacción del llamador: el admin a mano, el botón
     * "Pasar a ahorro extra" de Revisar Pagos (con `intakeId`) o el depósito automático por
     * WhatsApp (AutoApplyService, con `autoApplied`). Mismas reglas en los tres caminos.
     */
    async registerDepositWithClient(client: PoolClient, groupId: string, dto: ExtraSavingsDepositInput) {
        const amount = roundMoney(dto.amount);
        const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
        if (Number.isNaN(paidAt.getTime())) throw new BadRequestException('Fecha del depósito inválida');
        const group = await this.group(client, groupId, true);
        this.assertCapitalGroup(group);
        const config = extraSavingsConfig(group.modules_config);
        if (config.depositsPaused) throw new BadRequestException('Los depósitos de ahorro extra están pausados en este grupo');
        if (!(amount >= config.minDeposit)) {
            throw new BadRequestException(`El depósito mínimo de ahorro extra es $${config.minDeposit.toFixed(2)}`);
        }
        const date = ecuadorYMD(paidAt);
        if (date.y !== Number(group.cycle_year) || date.m + 1 > config.lastDepositMonth) {
            throw new BadRequestException('El depósito debe ser del ciclo del grupo y hasta el último mes que recibe depósitos');
        }
        const status = await this.memberStatus(client, groupId, dto.userId);
        if (!status) throw new BadRequestException('El socio no pertenece a este grupo');
        if (MEMBER_BLOCKED.includes(status)) throw new BadRequestException('Un socio suspendido o liquidado no puede depositar ahorro extra');
        if (dto.intakeId) {
            const intake = await client.query(
                `SELECT id FROM whatsapp_receipt_intakes WHERE id = $1 AND voucher_id IS NULL AND dismissed_at IS NULL FOR UPDATE`,
                [dto.intakeId],
            );
            if (!intake.rows.length) throw new ConflictException('Este comprobante ya fue resuelto o descartado');
        }

        await this.capital.lockGroup(client, groupId);
        const period = `${date.y}-${String(date.m + 1).padStart(2, '0')}`;
        const dueDate = ecuadorEndOfDayUTC(date.y, date.m, date.day);
        // Un segundo depósito del mismo mes suma al cargo del mes (UNIQUE group/user/period/
        // type) y se paga con su propio comprobante. El cargo vuelve a 'partial' un instante
        // dentro de la transacción y applyVoucherWithClient lo deja 'paid'.
        const chargeRes = await client.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes)
             VALUES ($1, $2, 'extra_savings', $3, $4, $5, 'pending', 'Ahorro extra')
             ON CONFLICT (group_id, user_id, period, type)
             DO UPDATE SET amount = charges.amount + EXCLUDED.amount,
                           due_date = GREATEST(charges.due_date, EXCLUDED.due_date),
                           status = CASE WHEN COALESCE(charges.paid_amount, 0) > 0 THEN 'partial' ELSE 'pending' END,
                           updated_at = NOW()
             RETURNING id`,
            [groupId, dto.userId, amount.toFixed(2), dueDate, period],
        );
        const chargeId = rowsOf<{ id: string }>(chargeRes)[0].id;
        const { voucherId } = await this.charges.applyVoucherWithClient(client, {
            charges: [{ id: chargeId, amount }],
            notes: dto.notes?.trim() || (dto.autoApplied
                ? JSON.stringify({ method: 'auto_apply_extra_savings', recordedAt: new Date().toISOString() })
                : 'Depósito de ahorro extra'),
            paidAt: paidAt.toISOString(),
            groupId,
            transactionId: dto.transactionId?.trim() || undefined,
            bankName: dto.bankName?.trim() || undefined,
            originName: dto.originName,
            originAccount: dto.originAccount,
            destinationName: dto.destinationName,
            destinationAccount: dto.destinationAccount,
            receiptDate: dto.receiptDate,
            intakeId: dto.intakeId,
            autoApplied: dto.autoApplied,
        });
        return { voucherId, chargeId, amount, paidAt };
    }

    /**
     * ¿El socio tiene cargos vencidos? El depósito automático por WhatsApp no se registra
     * si debe algo (iría a revisión con la sugerencia de pagar primero). Reloj real.
     */
    async hasOverdueCharges(client: PoolClient, groupId: string, userId: string): Promise<boolean> {
        const res = await client.query(
            `SELECT 1 FROM charges
             WHERE group_id = $1 AND user_id = $2 AND status IN ('pending', 'partial')
               AND type NOT IN ('extra_savings') AND due_date < NOW()
               AND COALESCE(interest_waived, false) = false
             LIMIT 1`,
            [groupId, userId],
        );
        return res.rows.length > 0;
    }

    /** Depósitos de ahorro extra del grupo (o de un socio): cada comprobante es un depósito. */
    async listDeposits(groupId: string, userId?: string) {
        const res = await this.db.query(
            `SELECT v.id AS voucher_id, c.user_id, va.amount::float AS amount, v.date, v.transaction_id, v.bank_name,
                    ${fullNameSql('u')} AS name
             FROM voucher_allocations va
             JOIN vouchers v ON v.id = va.voucher_id
             JOIN charges c ON c.id = va.charge_id
             JOIN users u ON u.id = c.user_id
             WHERE c.group_id = $1 AND c.type = 'extra_savings' AND ($2::uuid IS NULL OR c.user_id = $2)
             ORDER BY v.date DESC, v.created_at DESC`,
            [groupId, userId ?? null],
        );
        return rowsOf<{ voucher_id: string; user_id: string; amount: number; date: Date; transaction_id: string | null; bank_name: string | null; name: string }>(res);
    }

    // ── Retiros ──────────────────────────────────────────────────────────────

    async listWithdrawals(groupId: string, userId?: string) {
        const res = await this.db.query(
            `SELECT w.id, w.user_id, w.requested_amount::float AS requested_amount, w.approved_amount::float AS approved_amount,
                    w.status, w.reason, w.decision_note, w.created_at, w.decided_at, w.closed_at,
                    COALESCE(d.delivered, 0)::float AS delivered,
                    ${fullNameSql('u')} AS name
             FROM extra_savings_withdrawals w
             JOIN users u ON u.id = w.user_id
             LEFT JOIN (SELECT withdrawal_id, SUM(amount) AS delivered FROM extra_savings_withdrawal_deliveries GROUP BY 1) d
               ON d.withdrawal_id = w.id
             WHERE w.group_id = $1 AND ($2::uuid IS NULL OR w.user_id = $2)
             ORDER BY (w.status IN ('pending', 'approved')) DESC, w.created_at DESC
             LIMIT 200`,
            [groupId, userId ?? null],
        );
        const deliveries = await this.db.query(
            `SELECT id, withdrawal_id, amount::float AS amount, delivered_at, method, reference
             FROM extra_savings_withdrawal_deliveries WHERE group_id = $1 AND ($2::uuid IS NULL OR user_id = $2)
             ORDER BY delivered_at DESC`,
            [groupId, userId ?? null],
        );
        const books = await this.capital.loadBooks(this.db, groupId);
        const group = await this.group(this.db, groupId);
        const nextCut = nextCutDate(new Date(), extraSavingsConfig(group.modules_config).cutDay);
        const deliveryRows = rowsOf<{ id: string; withdrawal_id: string; amount: number; delivered_at: Date; method: string; reference: string | null }>(deliveries);
        return rowsOf<WithdrawalListRow>(res).map((row) => ({
            ...row,
            remaining: row.approved_amount != null ? roundMoney(row.approved_amount - row.delivered) : null,
            freeNow: fromCents(Math.max(0, books.members[row.user_id]?.extra.free ?? 0)),
            nextCutDate: nextCut,
            deliveries: deliveryRows.filter((d) => d.withdrawal_id === row.id),
        }));
    }

    async requestWithdrawal(userId: string, groupId: string, dto: { amount: number; reason?: string }) {
        const amount = roundMoney(dto.amount);
        if (!(amount > 0)) throw new BadRequestException('El monto debe ser mayor a 0');
        const reason = dto.reason?.trim().slice(0, 500) || null;
        const client = await this.db.getPool().connect();
        let created: { id: string; freeNow: number; groupName: string };
        try {
            await client.query('BEGIN');
            const group = await this.group(client, groupId, true);
            this.assertCapitalGroup(group);
            const status = await this.memberStatus(client, groupId, userId);
            if (!status) throw new ForbiddenException('No perteneces a este grupo');
            await this.capital.lockGroup(client, groupId);
            const balance = await this.extraBalanceCents(client, groupId, userId);
            if (toCents(amount) > balance.total) {
                throw new BadRequestException(`Tu ahorro extra es de $${fromCents(Math.max(0, balance.total)).toFixed(2)}; no puedes retirar más de eso`);
            }
            const res = await client.query(
                `INSERT INTO extra_savings_withdrawals (group_id, user_id, requested_amount, reason)
                 VALUES ($1, $2, $3, $4) RETURNING id`,
                [groupId, userId, amount.toFixed(2), reason],
            );
            await client.query('COMMIT');
            created = { id: rowsOf<{ id: string }>(res)[0].id, freeNow: fromCents(Math.max(0, balance.free)), groupName: group.name };
        } catch (e) {
            await client.query('ROLLBACK');
            if ((e as { code?: string })?.code === '23505') {
                throw new ConflictException('Ya tienes un retiro de ahorro extra en curso. Espera a que se resuelva o cancélalo.');
            }
            throw e;
        } finally {
            client.release();
        }
        void this.notifyAdminRequest(created.id, userId, groupId, amount, created.freeNow, created.groupName, reason)
            .catch((err) => this.logger.error(`No se pudo avisar la solicitud de retiro ${created.id}`, err));
        return { success: true, withdrawalId: created.id };
    }

    private async lockWithdrawal(client: PoolClient, id: string, groupId?: string): Promise<WithdrawalRow> {
        const res = await client.query('SELECT * FROM extra_savings_withdrawals WHERE id = $1 FOR UPDATE', [id]);
        const [row] = rowsOf<WithdrawalRow>(res);
        if (!row || (groupId && row.group_id !== groupId)) throw new NotFoundException('Solicitud de retiro no encontrada');
        return row;
    }

    /** El socio cancela su retiro (pendiente, o aprobado: lo ya entregado se queda entregado). */
    async cancelWithdrawal(id: string, actor: { userId?: string; admin?: string }) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');
            const row = await this.lockWithdrawal(client, id);
            if (actor.userId && row.user_id !== actor.userId) throw new ForbiddenException('Esta solicitud no es tuya');
            if (!['pending', 'approved'].includes(row.status)) throw new ConflictException('Esta solicitud ya está cerrada');
            await client.query(
                `UPDATE extra_savings_withdrawals SET status = 'cancelled', closed_at = NOW(),
                        decided_at = COALESCE(decided_at, NOW()), decided_by = COALESCE(decided_by, $2)
                 WHERE id = $1`,
                [id, actor.admin ?? actor.userId ?? null],
            );
            await client.query('COMMIT');
            return { success: true };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    async approveWithdrawal(groupId: string, id: string, dto: { amount?: number; note?: string }, admin: string) {
        const client = await this.db.getPool().connect();
        let approved: { row: WithdrawalRow; amount: number; freeNow: number };
        try {
            await client.query('BEGIN');
            const row = await this.lockWithdrawal(client, id, groupId);
            if (row.status !== 'pending') throw new ConflictException('Solo se aprueba una solicitud pendiente');
            const requested = Number(row.requested_amount);
            const amount = roundMoney(dto.amount ?? requested);
            if (!(amount > 0) || amount > requested) throw new BadRequestException('El monto aprobado debe ser mayor a 0 y no superar lo pedido');
            await this.capital.lockGroup(client, groupId);
            const balance = await this.extraBalanceCents(client, groupId, row.user_id);
            if (toCents(amount) > balance.total) throw new BadRequestException('El socio ya no tiene ese saldo de ahorro extra');
            await client.query(
                `UPDATE extra_savings_withdrawals SET status = 'approved', approved_amount = $2, decision_note = $3,
                        decided_at = NOW(), decided_by = $4
                 WHERE id = $1`,
                [id, amount.toFixed(2), dto.note?.trim().slice(0, 500) || null, admin],
            );
            await client.query('COMMIT');
            approved = { row, amount, freeNow: fromCents(Math.max(0, balance.free)) };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
        void this.notifyApproved(approved.row, approved.amount, approved.freeNow, dto.note ?? null)
            .catch((err) => this.logger.error(`No se pudo avisar la aprobación del retiro ${id}`, err));
        return { success: true };
    }

    async rejectWithdrawal(groupId: string, id: string, note: string, admin: string) {
        const reason = (note || '').trim().slice(0, 500);
        if (!reason) throw new BadRequestException('Indica el motivo del rechazo');
        const client = await this.db.getPool().connect();
        let row: WithdrawalRow;
        try {
            await client.query('BEGIN');
            row = await this.lockWithdrawal(client, id, groupId);
            if (row.status !== 'pending') throw new ConflictException('Solo se rechaza una solicitud pendiente');
            await client.query(
                `UPDATE extra_savings_withdrawals SET status = 'rejected', decision_note = $2, decided_at = NOW(),
                        decided_by = $3, closed_at = NOW()
                 WHERE id = $1`,
                [id, reason, admin],
            );
            await client.query('COMMIT');
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
        void this.notifyRejected(row, reason).catch((err) => this.logger.error(`No se pudo avisar el rechazo del retiro ${id}`, err));
        return { success: true };
    }

    /**
     * Registra una entrega (efectivo/transferencia) de un retiro aprobado. Nunca más de lo que
     * falta entregar ni de lo que el socio tiene LIBRE: lo prestado se entrega cuando vuelva.
     */
    async deliverWithdrawal(groupId: string, id: string, dto: {
        amount: number; method: 'cash' | 'transfer' | 'other'; reference?: string; idempotencyKey?: string; deliveredAt?: string;
    }, admin: string) {
        const amount = roundMoney(dto.amount);
        if (!(amount > 0)) throw new BadRequestException('El monto debe ser mayor a 0');
        const deliveredAt = dto.deliveredAt ? new Date(dto.deliveredAt) : new Date();
        if (Number.isNaN(deliveredAt.getTime())) throw new BadRequestException('Fecha de entrega inválida');
        const client = await this.db.getPool().connect();
        let done: { row: WithdrawalRow; remaining: number; extraBalance: number; duplicate?: boolean };
        try {
            await client.query('BEGIN');
            if (dto.idempotencyKey) {
                const existing = await client.query('SELECT withdrawal_id FROM extra_savings_withdrawal_deliveries WHERE idempotency_key = $1', [dto.idempotencyKey]);
                const [prior] = rowsOf<{ withdrawal_id: string }>(existing);
                if (prior) {
                    if (prior.withdrawal_id !== id) throw new ConflictException('Clave de idempotencia ya usada');
                    await client.query('COMMIT');
                    return { success: true, duplicate: true };
                }
            }
            const row = await this.lockWithdrawal(client, id, groupId);
            if (row.status !== 'approved') throw new ConflictException('Solo se entrega un retiro aprobado');
            await this.capital.lockGroup(client, groupId);
            const deliveredRes = await client.query(
                'SELECT COALESCE(SUM(amount), 0)::text AS total FROM extra_savings_withdrawal_deliveries WHERE withdrawal_id = $1',
                [id],
            );
            const remainingCents = toCents(Number(row.approved_amount)) - toCents(Number(rowsOf<{ total: string }>(deliveredRes)[0].total));
            if (toCents(amount) > remainingCents) {
                throw new BadRequestException(`Solo faltan $${fromCents(remainingCents).toFixed(2)} por entregar de este retiro`);
            }
            const balance = await this.extraBalanceCents(client, groupId, row.user_id);
            if (toCents(amount) > balance.free) {
                throw new BadRequestException(`Hoy el socio solo tiene $${fromCents(Math.max(0, balance.free)).toFixed(2)} libres de ahorro extra; lo demás está prestado y se entrega cuando vuelva`);
            }
            await client.query(
                `INSERT INTO extra_savings_withdrawal_deliveries
                    (withdrawal_id, group_id, user_id, amount, delivered_at, method, reference, idempotency_key, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                [id, groupId, row.user_id, amount.toFixed(2), deliveredAt, dto.method, dto.reference?.trim() || null, dto.idempotencyKey || null, admin],
            );
            const left = remainingCents - toCents(amount);
            if (left <= 0) {
                await client.query(`UPDATE extra_savings_withdrawals SET status = 'delivered', closed_at = NOW() WHERE id = $1`, [id]);
            }
            await client.query('COMMIT');
            done = { row, remaining: fromCents(left), extraBalance: fromCents(balance.total - toCents(amount)) };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
        void this.notifyDelivered(done.row, amount, deliveredAt, done.remaining, done.extraBalance)
            .catch((err) => this.logger.error(`No se pudo avisar la entrega del retiro ${id}`, err));
        return { success: true, remaining: done.remaining };
    }

    // ── Socio ────────────────────────────────────────────────────────────────

    /** El panel del socio usa el slug del grupo en la URL. */
    async getMineBySlugOrId(userId: string, slugOrId: string) {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        const res = await this.db.query(
            `SELECT id FROM savings_groups WHERE ${isUuid ? 'id = $1::uuid' : 'slug = $1'}`,
            [slugOrId],
        );
        const [group] = rowsOf<{ id: string }>(res);
        if (!group) throw new NotFoundException('Grupo no encontrado');
        return { groupId: group.id, ...(await this.getMine(userId, group.id)) };
    }

    async getMine(userId: string, groupId: string) {
        const group = await this.group(this.db, groupId);
        const status = await this.memberStatus(this.db, groupId, userId);
        if (!status) throw new ForbiddenException('No perteneces a este grupo');
        const config = extraSavingsConfig(group.modules_config);
        const enabled = usesCapitalBooks(group.capital_books) && config.enabled;
        if (!usesCapitalBooks(group.capital_books)) return { enabled: false };
        const [books, deposits, withdrawals] = await Promise.all([
            this.capital.getMemberBooks(groupId, userId),
            this.listDeposits(groupId, userId),
            this.listWithdrawals(groupId, userId),
        ]);
        const today = ecuadorYMD(new Date());
        return {
            enabled,
            config: {
                minDeposit: config.minDeposit,
                lastDepositMonth: config.lastDepositMonth,
                depositsOpen: enabled && !config.depositsPaused && today.y === Number(group.cycle_year) && today.m + 1 <= config.lastDepositMonth,
                nextCutDate: nextCutDate(new Date(), config.cutDay),
            },
            canRequestWithdrawal: enabled && !withdrawals.some((w) => ['pending', 'approved'].includes(w.status)),
            books,
            deposits: deposits.map(({ voucher_id, amount, date }) => ({ id: voucher_id, amount, date })),
            withdrawals: withdrawals.map((w) => ({
                id: w.id, requestedAmount: w.requested_amount, approvedAmount: w.approved_amount, status: w.status,
                reason: w.reason, decisionNote: w.decision_note, createdAt: w.created_at, delivered: w.delivered,
                remaining: w.remaining, nextCutDate: w.nextCutDate,
                deliveries: w.deliveries.map((d) => ({ amount: d.amount, deliveredAt: d.delivered_at })),
            })),
        };
    }

    // ── WhatsApp (después del COMMIT, deduplicado por notification_logs.receipt_key) ──

    private async send(input: { key: string; phone: string; text: string; subtype: string; groupId: string | null; userId: string | null; memberName: string | null }) {
        const log = await this.db.query(
            `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
             VALUES ($1, $2, $3, $4, 'custom', $5, $6, 'queued', $7)
             ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
             RETURNING id`,
            [input.groupId, input.userId, input.memberName, input.phone, input.subtype, input.text, input.key],
        );
        const [entry] = rowsOf<{ id: string }>(log);
        if (!entry) return;
        await this.queue.enqueue(input.phone, input.text, async () => { }, { logIds: [entry.id] });
    }

    private async member(userId: string, groupId: string) {
        const res = await this.db.query(
            `SELECT u.first_name, u.second_name, g.name AS group_name
             FROM users u, savings_groups g WHERE u.id = $1 AND g.id = $2`,
            [userId, groupId],
        );
        const [row] = rowsOf<{ first_name: string; second_name: string | null; group_name: string }>(res);
        return row ?? null;
    }

    /**
     * Un aviso del socio a quien recibe sus avisos (él, su jefe de familia o los dos; ver
     * messaging/recipients.ts). La clave del socio no cambia; la del jefe lleva «:head».
     */
    private async notifyMember(input: {
        key: string; subtype: string; groupId: string; userId: string;
        text: (reader: { firstName: string; recipientName: string | null; isSoma: boolean; groupName: string }) => string;
    }) {
        const member = await this.member(input.userId, input.groupId);
        if (!member) return;
        for (const reader of await noticeRecipientsFor(this.db, input.groupId, input.userId)) {
            await this.send({
                key: reader.route === 'head' ? `${input.key}:head` : input.key,
                phone: reader.phone, subtype: input.subtype, groupId: input.groupId, userId: input.userId, memberName: member.first_name,
                text: input.text({ ...greetingFields(reader), groupName: member.group_name }),
            });
        }
    }

    private async notifyDeposit(groupId: string, userId: string, voucherId: string, amount: number, date: Date) {
        const balance = await this.extraBalanceCents(this.db, groupId, userId);
        await this.notifyMember({
            key: `extra-savings:deposit:${voucherId}`, subtype: 'extra_savings_deposit', groupId, userId,
            text: (reader) => buildExtraSavingsDepositMessage({ ...reader, amount, date, extraBalance: fromCents(balance.total) }),
        });
    }

    private async notifyAdminRequest(id: string, userId: string, groupId: string, amount: number, freeNow: number, groupName: string, reason: string | null) {
        const phone = await adminTarget(this.adminChannel);
        if (!phone) return;
        const member = await this.member(userId, groupId);
        await this.send({
            key: `extra-savings:withdrawal:${id}:new`, phone, subtype: 'extra_savings_withdrawal_admin',
            groupId: null, userId: null, memberName: null,
            text: buildExtraSavingsWithdrawalAdminMessage({
                memberName: `${member?.first_name ?? ''} ${member?.second_name ?? ''}`.trim(), groupName, amount, freeNow, reason,
            }),
        });
    }

    private async notifyApproved(row: WithdrawalRow, amount: number, freeNow: number, note: string | null) {
        const group = await this.group(this.db, row.group_id);
        const deliveryDate = nextCutDate(new Date(), extraSavingsConfig(group.modules_config).cutDay);
        await this.notifyMember({
            key: `extra-savings:withdrawal:${row.id}:approved`, subtype: 'extra_savings_withdrawal_approved',
            groupId: row.group_id, userId: row.user_id,
            text: (reader) => buildExtraSavingsWithdrawalApprovedMessage({ ...reader, amount, freeNow, deliveryDate, note }),
        });
    }

    private async notifyRejected(row: WithdrawalRow, reason: string) {
        await this.notifyMember({
            key: `extra-savings:withdrawal:${row.id}:rejected`, subtype: 'extra_savings_withdrawal_rejected',
            groupId: row.group_id, userId: row.user_id,
            text: (reader) => buildExtraSavingsWithdrawalRejectedMessage({ ...reader, amount: Number(row.requested_amount), reason }),
        });
    }

    private async notifyDelivered(row: WithdrawalRow, amount: number, date: Date, remaining: number, extraBalance: number) {
        await this.notifyMember({
            key: `extra-savings:withdrawal:${row.id}:delivery:${date.toISOString()}:${amount}`, subtype: 'extra_savings_delivery',
            groupId: row.group_id, userId: row.user_id,
            text: (reader) => buildExtraSavingsDeliveryMessage({ ...reader, amount, date, remaining, extraBalance }),
        });
    }
}
