import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { TimeService } from '../time/time.service';
import { roundMoney } from '../common/money';
import { LoansService, loanPeriods } from './loans.service';
import {
    buildLoanRequestAdjustedMessage,
    buildLoanRequestAdminAlertMessage,
    buildLoanRequestRejectedMessage,
} from './loan-request-message-builder';
import { fullNameSql, greetingNameSql } from '../common/member-name';

export type LoanRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

// Monto mínimo de una solicitud: el máximo lo pone cada grupo (modules_config.loans.maxAmount).
export const LOAN_REQUEST_MIN_AMOUNT = 1;

const STATUS_DONE: Record<Exclude<LoanRequestStatus, 'pending'>, string> = {
    approved: 'aprobada',
    rejected: 'rechazada',
    cancelled: 'cancelada',
};

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const periodLabel = (period: string): string => {
    const [y, m] = period.split('-');
    return `${MONTHS[Number(m) - 1] ?? m} de ${y}`;
};

export interface LoanRequestEligibility {
    canRequest: boolean;
    reason: string | null;
    minAmount: number;
    maxAmount: number;      // 0 = sin límite
    maxTerm: number;        // 0 = no se puede pedir hoy
    interestRate: number;   // % mensual vigente
    paymentDay: number;
    firstPeriod: string;    // mes de la primera cuota si se aprobara hoy
    cycleYear: number;
}

interface GroupRow {
    id: string;
    name: string;
    cycle_year: number;
    modules_config: { loans?: { enabled?: boolean; maxAmount?: number | string; interestRate?: number | string; paymentDayOfMonth?: number | string } } | null;
}

interface RequestRow {
    id: string;
    group_id: string;
    user_id: string;
    amount: string;
    term_months: number;
    interest_rate: string;
    reason: string | null;
    status: LoanRequestStatus;
}

/**
 * Meses que puede pedir un socio hoy: las cuotas empiezan el mes siguiente, no pueden pasar
 * de diciembre del ciclo (assertLoanWithinCycle) ni caer en un mes donde ya tiene cuotas de
 * otro préstamo (assertNoOverlappingLoanInstallments). Pura, para poder probarla sin base.
 */
export function maxRequestTerm(candidatePeriods: string[], cycleYear: number, takenPeriods: string[]): number {
    const taken = new Set(takenPeriods);
    let term = 0;
    for (const period of candidatePeriods) {
        if (!period.startsWith(`${cycleYear}-`) || taken.has(period)) break;
        term++;
    }
    return term;
}

/**
 * Solicitudes de préstamo: el socio pide, la administración aprueba (tal cual o con cambios)
 * o rechaza. Aprobar crea el préstamo con LoansService.createLoanWithClient dentro de la
 * misma transacción que marca la solicitud, con la fila bloqueada (FOR UPDATE): dos
 * aprobaciones simultáneas no pueden crear dos préstamos. Ver docs/solicitudes-de-prestamo.md.
 */
@Injectable()
export class LoanRequestsService {
    private readonly logger = new Logger(LoanRequestsService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly loans: LoansService,
        private readonly time: TimeService,
        private readonly queue: NotificationQueueService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    // ── Socio ────────────────────────────────────────────────────────────────

    /** Solicitudes propias del socio en un grupo y si hoy puede pedir otra. */
    async getMine(userId: string, groupSlugOrId: string) {
        const group = await this.findGroup(this.db, groupSlugOrId);
        const status = await this.memberStatus(this.db, group.id, userId);
        if (!status) throw new ForbiddenException('No perteneces a este grupo');
        const requests = await this.db.query(
            `SELECT id, amount::float AS amount, term_months, interest_rate::float AS interest_rate, reason, status,
                    approved_amount::float AS approved_amount, approved_term_months, resolution_note,
                    resolved_at, loan_id, created_at
             FROM loan_requests
             WHERE group_id = $1 AND user_id = $2
             ORDER BY created_at DESC
             LIMIT 50`,
            [group.id, userId],
        );
        const eligibility = await this.eligibility(this.db, group, userId, status);
        return { groupId: group.id, requests: requests.rows, eligibility };
    }

    async create(userId: string, dto: { groupId: string; amount: number; termMonths: number; reason?: string }) {
        const amount = roundMoney(dto.amount);
        const reason = dto.reason?.trim() || null;
        const client = await this.db.getPool().connect();
        let created: { id: string; memberName: string; groupName: string };
        try {
            await client.query('BEGIN');
            const group = await this.findGroup(client, dto.groupId);
            const status = await this.memberStatus(client, group.id, userId);
            if (!status) throw new ForbiddenException('No perteneces a este grupo');
            // Serializa las solicitudes del mismo socio (doble clic, dos pestañas): la segunda
            // espera y ve la primera pendiente. El índice único parcial es la última barrera.
            await client.query(`SELECT pg_advisory_xact_lock(hashtext('loan-request:' || $1 || ':' || $2))`, [group.id, userId]);
            const rules = await this.eligibility(client, group, userId, status);
            if (!rules.canRequest) throw new BadRequestException(rules.reason);
            if (amount < rules.minAmount) {
                throw new BadRequestException(`El monto mínimo es $${rules.minAmount.toFixed(2)}.`);
            }
            if (rules.maxAmount > 0 && amount > rules.maxAmount) {
                throw new BadRequestException(`El máximo por préstamo en este grupo es $${rules.maxAmount.toFixed(2)}.`);
            }
            if (dto.termMonths > rules.maxTerm) {
                throw new BadRequestException(`Hoy puedes pedir un plazo de hasta ${rules.maxTerm} ${rules.maxTerm === 1 ? 'mes' : 'meses'}.`);
            }
            const res = await client.query(
                `INSERT INTO loan_requests (group_id, user_id, amount, term_months, interest_rate, reason)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING id`,
                [group.id, userId, amount.toFixed(2), dto.termMonths, rules.interestRate, reason],
            );
            const member = await client.query(
                `SELECT ${fullNameSql('u')} AS name FROM users u WHERE u.id = $1`,
                [userId],
            );
            const inserted = res.rows[0] as { id: string };
            const name = (member.rows[0] as { name?: string } | undefined)?.name;
            created = { id: inserted.id, memberName: name || '', groupName: group.name };
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            if ((error as { code?: string }).code === '23505') {
                throw new ConflictException('Ya tienes una solicitud pendiente en este grupo.');
            }
            throw error;
        } finally {
            client.release();
        }

        this.notifyAdmin(created.id, {
            memberName: created.memberName, groupName: created.groupName, amount, termMonths: dto.termMonths, reason,
        }).catch((err) => this.logger.error(`No se pudo avisar a la administración de la solicitud ${created.id}`, err as Error));
        return { id: created.id, status: 'pending' as const };
    }

    async cancel(userId: string, requestId: string) {
        const res = await this.db.query(
            `UPDATE loan_requests
             SET status = 'cancelled', resolved_by = $2, resolved_at = NOW(), updated_at = NOW()
             WHERE id = $1 AND user_id = $2 AND status = 'pending'
             RETURNING id`,
            [requestId, userId],
        );
        if (res.rows.length) return { id: requestId, status: 'cancelled' as const };
        const current = await this.db.query('SELECT status FROM loan_requests WHERE id = $1 AND user_id = $2', [requestId, userId]);
        if (!current.rows.length) throw new NotFoundException('Solicitud no encontrada');
        throw this.alreadyResolved(current.rows[0] as { status: LoanRequestStatus });
    }

    // ── Administración ───────────────────────────────────────────────────────

    async listForGroup(groupId: string) {
        const res = await this.db.query(
            `SELECT r.id, r.user_id, r.amount::float AS amount, r.term_months, r.interest_rate::float AS interest_rate,
                    r.reason, r.status, r.approved_amount::float AS approved_amount, r.approved_term_months,
                    r.resolution_note, r.resolved_by, r.resolved_at, r.loan_id, r.created_at,
                    u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name,
                    gm.status AS member_status
             FROM loan_requests r
             JOIN users u ON u.id = r.user_id
             LEFT JOIN group_members gm ON gm.group_id = r.group_id AND gm.user_id = r.user_id
             WHERE r.group_id = $1
             ORDER BY (r.status = 'pending') DESC, r.created_at DESC
             LIMIT 200`,
            [groupId],
        );
        return res.rows as Array<Record<string, unknown>>;
    }

    /**
     * Historial completo del grupo para el panel de administración: cada solicitud con lo que
     * pasó después (el préstamo que creó y cómo va: pagado, cuotas vencidas, próxima fecha) y
     * los avisos de WhatsApp que generó; y los pedidos que llegaron por WhatsApp. Solo lectura.
     */
    async getHistory(groupId: string) {
        const requests = await this.db.query(
            `SELECT r.id, r.user_id, r.amount::float AS amount, r.term_months, r.interest_rate::float AS interest_rate,
                    r.reason, r.status, r.approved_amount::float AS approved_amount, r.approved_term_months,
                    r.resolution_note, r.resolved_by, r.resolved_at, r.loan_id, r.created_at,
                    u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name,
                    gm.status AS member_status,
                    l.notified_at AS loan_notified_at,
                    lp.total::float AS loan_total, lp.paid::float AS loan_paid,
                    COALESCE(lp.overdue, 0)::int AS loan_overdue, lp.next_due AS loan_next_due,
                    COALESCE(lp.installments, 0)::int AS loan_installments, COALESCE(lp.settled, 0)::int AS loan_settled,
                    COALESCE(n.notices, '[]'::json) AS notices
             FROM loan_requests r
             JOIN users u ON u.id = r.user_id
             LEFT JOIN group_members gm ON gm.group_id = r.group_id AND gm.user_id = r.user_id
             LEFT JOIN loans l ON l.id = r.loan_id
             LEFT JOIN LATERAL (
                 SELECT SUM(c.amount) AS total,
                        SUM(LEAST(c.amount, GREATEST(COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0), 0))) AS paid,
                        COUNT(*) FILTER (WHERE c.status <> 'paid' AND c.due_date < NOW()) AS overdue,
                        MIN(c.due_date) FILTER (WHERE c.status <> 'paid') AS next_due,
                        COUNT(DISTINCT c.period) AS installments,
                        COUNT(DISTINCT c.period) - COUNT(DISTINCT c.period) FILTER (WHERE c.status <> 'paid') AS settled
                 FROM charges c WHERE r.loan_id IS NOT NULL AND c.loan_id = r.loan_id
             ) lp ON true
             LEFT JOIN LATERAL (
                 SELECT json_agg(json_build_object(
                            'kind', split_part(nl.receipt_key, ':', 3),
                            'status', COALESCE(d.state, nl.status),
                            'at', nl.created_at) ORDER BY nl.created_at) AS notices
                 FROM notification_logs nl
                 LEFT JOIN notification_deliveries d ON d.id = nl.delivery_id
                 WHERE nl.receipt_key LIKE 'loan-request:' || r.id::text || ':%'
             ) n ON true
             WHERE r.group_id = $1
             ORDER BY r.created_at DESC
             LIMIT 1000`,
            [groupId],
        );
        let inquiries: Array<Record<string, unknown>> = [];
        try {
            const res = await this.db.query(
                `SELECT i.id, i.user_id, i.outcome, i.created_at,
                        u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name,
                        COALESCE(d.state, nl.status) AS delivery_status
                 FROM loan_whatsapp_inquiries i
                 LEFT JOIN users u ON u.id = i.user_id
                 LEFT JOIN notification_logs nl ON nl.id = i.notification_log_id
                 LEFT JOIN notification_deliveries d ON d.id = nl.delivery_id
                 WHERE i.group_id = $1
                 ORDER BY i.created_at DESC
                 LIMIT 500`,
                [groupId],
            );
            inquiries = res.rows as Array<Record<string, unknown>>;
        } catch (error) {
            // Sin la migración 1789220000000 el historial sale igual, sin los pedidos por WhatsApp.
            if ((error as { code?: string }).code !== '42P01') throw error;
        }
        return { requests: requests.rows as Array<Record<string, unknown>>, inquiries };
    }

    async approve(requestId: string, resolvedBy: string, dto: { amount?: number; termMonths?: number; note?: string }) {
        const note = dto.note?.trim() || null;
        const client = await this.db.getPool().connect();
        let outcome: { loanId: string; request: RequestRow; amount: number; termMonths: number; rate: number; groupName: string };
        try {
            await client.query('BEGIN');
            const request = await this.lockPending(client, requestId);
            const group = await this.findGroup(client, request.group_id);
            const amount = roundMoney(dto.amount ?? Number(request.amount));
            const termMonths = dto.termMonths ?? request.term_months;
            const rate = Number(group.modules_config?.loans?.interestRate || 0);
            // Mismo camino y mismas validaciones que un préstamo creado a mano: grupo con
            // préstamos habilitados, socio activo, monto máximo, cuotas dentro del ciclo y sin
            // cruzarse con otro préstamo. La fecha es el reloj del negocio (TimeService), igual
            // que el simulatedDate que manda LoanRequestModal.
            const loanId = await this.loans.createLoanWithClient(client, {
                groupId: request.group_id,
                userId: request.user_id,
                amount,
                interestRate: rate,
                termMonths,
                notes: request.reason ? `Solicitud del socio: ${request.reason}` : 'Solicitud del socio',
                simulatedDate: this.time.now().toISOString(),
            });
            await client.query(
                `UPDATE loan_requests
                 SET status = 'approved', approved_amount = $2, approved_term_months = $3, resolution_note = $4,
                     resolved_by = $5, resolved_at = NOW(), loan_id = $6, updated_at = NOW()
                 WHERE id = $1`,
                [requestId, amount.toFixed(2), termMonths, note, resolvedBy, loanId],
            );
            await client.query('COMMIT');
            outcome = { loanId, request, amount, termMonths, rate, groupName: group.name };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }

        const { loanId, request, amount, termMonths, rate, groupName } = outcome;
        const changed = amount !== Number(request.amount) || termMonths !== request.term_months || rate !== Number(request.interest_rate);
        // Después del COMMIT y en orden: primero qué cambió (si cambió algo), luego el plan de
        // pago de siempre. Un fallo de envío nunca deshace la aprobación.
        void (async () => {
            if (changed) {
                await this.notifyAdjusted(request, { amount, termMonths, rate, note, groupName }).catch((err) =>
                    this.logger.error(`No se pudo avisar el cambio de la solicitud ${requestId}`, err as Error));
            }
            await this.loans.notifyLoanPlan(loanId);
        })();
        return { id: requestId, status: 'approved' as const, loanId, adjusted: changed };
    }

    async reject(requestId: string, resolvedBy: string, reason: string) {
        const note = reason.trim();
        if (note.length < 3) throw new BadRequestException('Escribe el motivo del rechazo.');
        const res = await this.db.query(
            `UPDATE loan_requests
             SET status = 'rejected', resolution_note = $2, resolved_by = $3, resolved_at = NOW(), updated_at = NOW()
             WHERE id = $1 AND status = 'pending'
             RETURNING id, group_id, user_id, amount::float AS amount, term_months`,
            [requestId, note, resolvedBy],
        );
        if (!res.rows.length) {
            const current = await this.db.query('SELECT status FROM loan_requests WHERE id = $1', [requestId]);
            if (!current.rows.length) throw new NotFoundException('Solicitud no encontrada');
            throw this.alreadyResolved(current.rows[0] as { status: LoanRequestStatus });
        }
        const row = res.rows[0] as { id: string; group_id: string; user_id: string; amount: number; term_months: number };
        this.notifyRejected(row, note).catch((err) =>
            this.logger.error(`No se pudo avisar el rechazo de la solicitud ${requestId}`, err as Error));
        return { id: requestId, status: 'rejected' as const };
    }

    // ── Reglas ───────────────────────────────────────────────────────────────

    private async eligibility(
        runner: Pick<PoolClient, 'query'> | DatabaseService, group: GroupRow, userId: string, memberStatus: string,
    ): Promise<LoanRequestEligibility> {
        const config = group.modules_config?.loans || {};
        const cycleYear = Number(group.cycle_year);
        const candidates = loanPeriods(this.time.now(), 12);
        const base = {
            minAmount: LOAN_REQUEST_MIN_AMOUNT,
            maxAmount: Math.max(0, Number(config.maxAmount) || 0),
            interestRate: Number(config.interestRate || 0),
            paymentDay: Number(config.paymentDayOfMonth || 15),
            firstPeriod: candidates[0],
            cycleYear,
        };
        const blocked = (reason: string, maxTerm = 0): LoanRequestEligibility => ({ ...base, canRequest: false, reason, maxTerm });

        if (!config.enabled) return blocked('Los préstamos no están habilitados en este grupo.');
        if (['suspended', 'settled'].includes(memberStatus)) {
            return blocked('Tu cuenta en este grupo está suspendida, así que no puedes pedir préstamos.');
        }
        const pending = await runner.query(
            `SELECT 1 FROM loan_requests WHERE group_id = $1 AND user_id = $2 AND status = 'pending' LIMIT 1`,
            [group.id, userId],
        );
        const taken = await runner.query(
            `SELECT DISTINCT period FROM charges
             WHERE group_id = $1 AND user_id = $2 AND period = ANY($3::text[])
               AND type IN ('loan_capital', 'loan_interest', 'loan_payment')`,
            [group.id, userId, candidates],
        );
        const takenPeriods = (taken.rows as Array<{ period: string }>).map((r) => r.period);
        const maxTerm = maxRequestTerm(candidates, cycleYear, takenPeriods);
        if (pending.rows.length) {
            return blocked('Ya tienes una solicitud pendiente. Espera la respuesta o cancélala para pedir otra.', maxTerm);
        }
        if (maxTerm === 0) {
            if (!candidates[0].startsWith(`${cycleYear}-`)) {
                return blocked(`El grupo cierra en diciembre de ${cycleYear}: ya no quedan meses para pagar cuotas.`);
            }
            return blocked(
                `Ya tienes una cuota de préstamo en ${periodLabel(candidates[0])}. ` +
                'Un préstamo nuevo empieza a cobrarse el mes siguiente y no puede caer en un mes que ya tiene cuota de otro préstamo, así que por ahora no puedes pedir otro.',
            );
        }
        return { ...base, canRequest: true, reason: null, maxTerm };
    }

    private async findGroup(runner: Pick<PoolClient, 'query'> | DatabaseService, slugOrId: string): Promise<GroupRow> {
        const res = await runner.query(
            `SELECT id, name, cycle_year, modules_config FROM savings_groups WHERE id::text = $1 OR slug = $1 LIMIT 1`,
            [slugOrId],
        );
        if (!res.rows.length) throw new NotFoundException('Grupo no encontrado');
        return res.rows[0] as GroupRow;
    }

    private async memberStatus(runner: Pick<PoolClient, 'query'> | DatabaseService, groupId: string, userId: string): Promise<string | null> {
        const res = await runner.query('SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
        if (!res.rows.length) return null;
        return String((res.rows[0] as { status?: string }).status || 'active');
    }

    private async lockPending(client: PoolClient, requestId: string): Promise<RequestRow> {
        const res = await client.query(
            `SELECT id, group_id, user_id, amount, term_months, interest_rate, reason, status
             FROM loan_requests WHERE id = $1 FOR UPDATE`,
            [requestId],
        );
        if (!res.rows.length) throw new NotFoundException('Solicitud no encontrada');
        const row = res.rows[0] as RequestRow;
        if (row.status !== 'pending') {
            throw this.alreadyResolved(row);
        }
        return row;
    }

    private alreadyResolved(row: { status: LoanRequestStatus }): ConflictException {
        return new ConflictException(`Esta solicitud ya fue ${STATUS_DONE[row.status as Exclude<LoanRequestStatus, 'pending'>]}.`);
    }

    // ── WhatsApp ─────────────────────────────────────────────────────────────

    // notification_logs primero con una clave única por solicitud y tipo de aviso (receipt_key):
    // reintentar nunca duplica el mensaje. Luego la cola durable, que actualiza el log.
    private async send(input: {
        key: string; phone: string; text: string; subtype: string; category: 'loan_disbursed' | 'custom';
        groupId: string | null; userId: string | null; memberName: string | null;
    }) {
        const log = await this.db.query(
            `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'queued', $8)
             ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
             RETURNING id`,
            [input.groupId, input.userId, input.memberName, input.phone, input.category, input.subtype, input.text, input.key],
        );
        if (!log.rows.length) return;
        await this.queue.enqueue(input.phone, input.text, async () => { }, {
            priority: 'high',
            logIds: [(log.rows[0] as { id: string }).id],
        });
    }

    private async notifyAdmin(requestId: string, input: { memberName: string; groupName: string; amount: number; termMonths: number; reason: string | null }) {
        const phone = await adminTarget(this.adminChannel);
        if (!phone) return;
        await this.send({
            key: `loan-request:${requestId}:new`,
            phone,
            text: buildLoanRequestAdminAlertMessage(input),
            subtype: 'loan_request_admin',
            category: 'custom',
            groupId: null,
            userId: null,
            memberName: null,
        });
    }

    private async member(userId: string, groupId: string) {
        const res = await this.db.query(
            `SELECT ${greetingNameSql('u')} AS first_name, soma_contact_phone(g.id, u.id) AS telefono, g.name AS group_name
             FROM users u, savings_groups g WHERE u.id = $1 AND g.id = $2`,
            [userId, groupId],
        );
        const row = res.rows[0] as { first_name: string; telefono: string | null; group_name: string } | undefined;
        const phone = (row?.telefono || '').trim();
        return row && phone ? { ...row, phone } : null;
    }

    private async notifyRejected(row: { id: string; group_id: string; user_id: string; amount: number; term_months: number }, reason: string) {
        const member = await this.member(row.user_id, row.group_id);
        if (!member) return;
        await this.send({
            key: `loan-request:${row.id}:rejected`,
            phone: member.phone,
            text: buildLoanRequestRejectedMessage({
                firstName: member.first_name, groupName: member.group_name, amount: row.amount, termMonths: row.term_months, reason,
            }),
            subtype: 'loan_request_rejected',
            category: 'loan_disbursed',
            groupId: row.group_id,
            userId: row.user_id,
            memberName: member.first_name,
        });
    }

    private async notifyAdjusted(
        request: RequestRow,
        approved: { amount: number; termMonths: number; rate: number; note: string | null; groupName: string },
    ) {
        const member = await this.member(request.user_id, request.group_id);
        if (!member) return;
        await this.send({
            key: `loan-request:${request.id}:adjusted`,
            phone: member.phone,
            text: buildLoanRequestAdjustedMessage({
                firstName: member.first_name,
                groupName: approved.groupName,
                requestedAmount: Number(request.amount),
                requestedTermMonths: request.term_months,
                requestedRate: Number(request.interest_rate),
                approvedAmount: approved.amount,
                approvedTermMonths: approved.termMonths,
                approvedRate: approved.rate,
                note: approved.note,
            }),
            subtype: 'loan_request_adjusted',
            category: 'loan_disbursed',
            groupId: request.group_id,
            userId: request.user_id,
            memberName: member.first_name,
        });
    }
}
