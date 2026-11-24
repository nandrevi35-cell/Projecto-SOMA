import { fromCents, splitCents, toCents } from '../common/money';
import { Injectable, BadRequestException, ConflictException, NotFoundException, Logger } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import type { PoolClient } from 'pg';
import { roundCents } from '../charges/charges.service';
import { computeLoanSplit } from '../charges/loan-math';
import { ecuadorYMD } from '../notifications/fine-utils';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { groupDueDate } from '../groups/group-config';
import { buildLoanPlanMessage, LoanPlanInstallment } from './loan-message-builder';

export interface CreateLoanInput {
    groupId: string;
    userId: string;
    amount: number;
    interestRate: number;
    termMonths: number;
    notes?: string;
    simulatedDate?: string;
}

// Períodos 'YYYY-MM' de las cuotas: empiezan el mes siguiente a la fecha del préstamo
// (calendario de Ecuador). Única fuente para crear el préstamo y para calcular de antemano
// qué meses ocuparía una solicitud.
export function loanPeriods(baseDate: Date, termMonths: number): string[] {
    const base = ecuadorYMD(baseDate);
    return Array.from({ length: termMonths }, (_, k) => {
        const targetMonth = base.m + k + 1;
        return `${base.y + Math.floor(targetMonth / 12)}-${String((targetMonth % 12) + 1).padStart(2, '0')}`;
    });
}

@Injectable()
export class LoansService {
    private readonly logger = new Logger(LoansService.name);

    constructor(
        private db: DatabaseService,
        private notificationQueue: NotificationQueueService,
    ) { }

    // charges tiene UNIQUE (group_id, user_id, period, type) y las cuotas se insertan con
    // ON CONFLICT ... DO UPDATE SET amount = charges.amount + EXCLUDED.amount: si el socio ya
    // tiene una cuota de préstamo ese mes, la nueva se SUMA a la existente y le pisa el
    // loan_id, así que el préstamo anterior pierde el registro de esos meses. Decisión del
    // grupo (2026-10-27): no se permiten préstamos con cuotas en los mismos meses.
    private async assertNoOverlappingLoanInstallments(
        client: PoolClient, groupId: string, userId: string, periods: string[], excludeLoanId?: string,
    ): Promise<void> {
        // Serializa por socio: dos préstamos creados a la vez pasarían ambos la consulta y
        // se fusionarían igual. El lock se libera con la transacción.
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('loan-installments:' || $1 || ':' || $2))`, [groupId, userId]);
        const res = await client.query(
            `SELECT DISTINCT period FROM charges
             WHERE group_id = $1 AND user_id = $2 AND period = ANY($3::text[])
               AND type IN ('loan_capital', 'loan_interest', 'loan_payment')
               AND ($4::uuid IS NULL OR loan_id IS DISTINCT FROM $4::uuid)
             ORDER BY period`,
            [groupId, userId, periods, excludeLoanId ?? null],
        );
        const taken = (res.rows as Array<{ period: string }>).map((row) => row.period);
        if (taken.length) {
            throw new BadRequestException(
                `El socio ya tiene cuotas de otro préstamo en ${taken.join(', ')}. ` +
                'Un préstamo nuevo debe empezar después de la última cuota del anterior (o consolida/reestructura el anterior primero).',
            );
        }
    }

    // Un grupo dura exactamente su cycle_year (enero-diciembre); el año siguiente es un grupo
    // nuevo. Una cuota fuera del ciclo quedaría cobrándose en un grupo ya cerrado.
    private async assertLoanWithinCycle(client: PoolClient, groupId: string, periods: string[]) {
        const res = await client.query('SELECT cycle_year FROM savings_groups WHERE id = $1', [groupId]);
        const cycleYear = Number((res.rows[0] as { cycle_year?: number } | undefined)?.cycle_year);
        const outside = periods.filter((period) => !period.startsWith(`${cycleYear}-`));
        if (!outside.length) return;
        if (outside.length === periods.length) {
            throw new BadRequestException(`El grupo cierra en diciembre de ${cycleYear}: ya no quedan meses del ciclo para cobrar cuotas.`);
        }
        throw new BadRequestException(
            `Las cuotas deben terminar en diciembre de ${cycleYear}, cuando cierra el grupo; ` +
            `este plazo llega hasta ${outside[outside.length - 1]}. Elige un plazo más corto.`,
        );
    }

    async createLoan(dto: CreateLoanInput) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');
            const loanId = await this.createLoanWithClient(client, dto);
            await client.query('COMMIT');

            // Aviso automático del plan de pago al prestatario (monto, interés, cuota,
            // total, calendario). Fire-and-forget tras el COMMIT -- igual que
            // notifyReceiptStatus: nunca debe tumbar ni demorar la creación del préstamo
            // si el envío/registro falla. La cola (NotificationQueueService) se encarga
            // del ritmo anti-baneo y de registrar sent/failed en notification_logs.
            this.notifyLoanPlan(loanId).catch((err) => {
                this.logger.error(`Fallo al notificar plan de pago del préstamo ${loanId}`, err as Error);
            });

            return { success: true, loanId };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // Crea el préstamo y todas sus cuotas dentro de la transacción del llamador (que hace
    // BEGIN/COMMIT y, después del COMMIT, notifyLoanPlan). Lo usan createLoan y la
    // aprobación de una solicitud (LoanRequestsService.approve), para que ambos caminos
    // validen exactamente lo mismo.
    async createLoanWithClient(client: PoolClient, dto: CreateLoanInput): Promise<string> {
        const groupRes = await client.query('SELECT modules_config FROM savings_groups WHERE id = $1 FOR SHARE', [dto.groupId]);
        if (!groupRes.rows.length) throw new NotFoundException('Grupo no encontrado');
        const config = groupRes.rows[0].modules_config?.loans;
        if (!config?.enabled) throw new BadRequestException('Los préstamos no están habilitados en este grupo');
        const membership = await client.query('SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2 FOR SHARE', [dto.groupId, dto.userId]);
        if (!membership.rows.length || ['suspended', 'settled'].includes(membership.rows[0].status)) {
            throw new BadRequestException('El préstamo requiere un socio activo del grupo');
        }
        if (Number(config.maxAmount) > 0 && dto.amount > Number(config.maxAmount)) {
            throw new BadRequestException(`El máximo por préstamo es $${Number(config.maxAmount).toFixed(2)}`);
        }
        const configuredRate = Number(config.interestRate || 0);
        if (!Number.isFinite(configuredRate) || configuredRate < 0 || dto.interestRate !== configuredRate) {
            throw new BadRequestException('La tasa debe coincidir con la configuración actual del grupo');
        }
        const paymentDay = Number(config.paymentDayOfMonth || 15);
        if (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31) {
            throw new BadRequestException('Día de pago inválido');
        }

        // Use simulated date if provided, otherwise fall back to NOW()
        const baseDate = dto.simulatedDate ? new Date(dto.simulatedDate) : new Date();

        // 1. Create Loan (Active by default) — use simulated date for created_at
        const loanQuery = `
            INSERT INTO loans (group_id, user_id, amount, original_amount, interest_rate, term_months, status, notes, created_at)
            VALUES ($1, $2, $3, $3, $4, $5, 'active', $6, $7)
            RETURNING id, created_at
        `;
        const loanRes = await client.query(loanQuery, [dto.groupId, dto.userId, dto.amount, dto.interestRate, dto.termMonths || 1, dto.notes || '', baseDate]);
        const loanId = loanRes.rows[0].id;

        // 2. Generate Installment Charges (Cuotas)
        // Logic: Payments start next month from the simulated date
        // Capital e interés como cargos independientes (type='loan_capital'/
        // 'loan_interest') -- ver plan "Valores Independientes". Antes era un solo
        // cargo 'loan_payment' con capital+interés combinados; los préstamos ya
        // existentes conservan ese formato (los reportes siguen soportando ambos).
        // Fórmula única: ver loan-math.ts computeLoanSplit
        const { interestPerMonth } = computeLoanSplit({
            amount: dto.amount, interest_rate: dto.interestRate, term_months: dto.termMonths,
        });
        // En centavos: el capital se reparte para que las cuotas SUMEN EXACTO el monto prestado
        // (100 / 3 -> 33.33 + 33.33 + 33.34). Antes cada cuota era capitalPerMonth.toFixed(2)
        // y 7 préstamos quedaron con capital de 99.99, 200.01, etc. (auditoría 2026-10-24).
        const capitalCents = splitCents(toCents(dto.amount), dto.termMonths);
        const interestCents = toCents(interestPerMonth);

        const periods = loanPeriods(baseDate, dto.termMonths);
        await this.assertLoanWithinCycle(client, dto.groupId, periods);
        await this.assertNoOverlappingLoanInstallments(client, dto.groupId, dto.userId, periods, String(loanId));

        for (let i = 1; i <= dto.termMonths; i++) {
            const base = ecuadorYMD(baseDate);
            const targetMonth = base.m + i;
            const year = base.y + Math.floor(targetMonth / 12);
            const month0 = targetMonth % 12;
            const month = String(month0 + 1).padStart(2, '0');
            const period = `${year}-${month}`;

            // Vencimiento al final del día en Ecuador, ajustado al calendario del mes.
            const dueDate = groupDueDate(year, month0, paymentDay);

            // Mismo formato de notes que antes ("Préstamo <id>") -- varias queries y
            // el frontend identifican a qué préstamo pertenece un cargo parseando este
            // texto (c.notes LIKE '%'||loan.id||'%').
            const chargeQuery = `
                INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes, loan_id)
                VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8)
                ON CONFLICT (group_id, user_id, period, type)
                DO UPDATE SET amount = charges.amount + EXCLUDED.amount,
                              notes = charges.notes || ' | ' || EXCLUDED.notes,
                              loan_id = EXCLUDED.loan_id,
                              updated_at = NOW()
            `;

            await client.query(chargeQuery, [
                dto.groupId, dto.userId, 'loan_capital', fromCents(capitalCents[i - 1]).toFixed(2), dueDate, period,
                `Capital ${i}/${dto.termMonths} - Préstamo ${loanId}`, loanId
            ]);
            await client.query(chargeQuery, [
                dto.groupId, dto.userId, 'loan_interest', fromCents(interestCents).toFixed(2), dueDate, period,
                `Interés ${i}/${dto.termMonths} - Préstamo ${loanId}`, loanId
            ]);
        }

        return String(loanId);
    }

    // Envía por WhatsApp el plan de pago de un préstamo al teléfono propio del
    // prestatario. Idempotente vía loans.notified_at: si ya se notificó, no reenvía
    // (evita duplicar el aviso si el flujo de creación se reintenta). El calendario se
    // lee de las cuotas reales en `charges` (no se recalcula), así refleja también
    // reestructuras y préstamos con formato legado (loan_payment combinado).
    async notifyLoanPlan(loanId: string): Promise<void> {
        try {
            const loanRes = await this.db.query(
                `SELECT l.id, l.group_id, l.user_id, l.original_amount, l.amount,
                        l.interest_rate, l.term_months, l.notified_at,
                        u.first_name, u.telefono, g.slug AS group_slug
                 FROM loans l
                 JOIN users u ON u.id = l.user_id
                 JOIN savings_groups g ON g.id = l.group_id
                 WHERE l.id = $1`,
                [loanId],
            );
            if (loanRes.rows.length === 0) return;
            const loan = loanRes.rows[0];

            if (loan.notified_at) return; // ya se avisó -- no reenviar
            const phone = (loan.telefono || '').trim();
            if (!phone) {
                this.logger.warn(`Préstamo ${loanId}: el prestatario no tiene teléfono registrado -- no se envía el plan de pago.`);
                return;
            }

            // Cuotas del préstamo agrupadas por período. loan_payment = formato legado
            // (capital+interés combinados en un solo cargo); lo separamos con la fórmula
            // única para poder mostrar el desglose igual que en los préstamos nuevos.
            const split = computeLoanSplit(loan);
            const chargesRes = await this.db.query(
                `SELECT period, MIN(due_date) AS due_date,
                        SUM(CASE WHEN type = 'loan_capital'  THEN amount ELSE 0 END)::float AS capital,
                        SUM(CASE WHEN type = 'loan_interest' THEN amount ELSE 0 END)::float AS interest,
                        SUM(CASE WHEN type = 'loan_payment'  THEN amount ELSE 0 END)::float AS combined
                 FROM charges
                 WHERE loan_id = $1 AND type IN ('loan_capital', 'loan_interest', 'loan_payment')
                 GROUP BY period
                 ORDER BY period ASC`,
                [loanId],
            );

            const installments: LoanPlanInstallment[] = chargesRes.rows.map((r: any) => {
                const combined = Number(r.combined) || 0;
                if (combined > 0 && Number(r.capital) === 0 && Number(r.interest) === 0) {
                    // Cuota legada: repartir el combinado en capital/interés con la fórmula única.
                    const interest = Math.min(split.interestPerMonth, combined);
                    return { period: r.period, dueDate: r.due_date, capital: combined - interest, interest };
                }
                return { period: r.period, dueDate: r.due_date, capital: Number(r.capital) || 0, interest: Number(r.interest) || 0 };
            });

            if (installments.length === 0) {
                this.logger.warn(`Préstamo ${loanId}: sin cuotas registradas -- no se envía el plan de pago.`);
                return;
            }

            const seed = String(loanId).split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
            const text = buildLoanPlanMessage({
                firstName: loan.first_name,
                amount: Number(loan.original_amount ?? loan.amount),
                interestRate: Number(loan.interest_rate),
                termMonths: Number(loan.term_months),
                installments,
                seed,
                groupSlug: loan.group_slug,
            });

            const period = installments[0].period;
            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, message, status, subtype, period)
                 VALUES ($1, $2, $3, $4, 'loan_disbursed', $5, 'queued', 'loan_plan', $6) RETURNING id`,
                [loan.group_id, loan.user_id, loan.first_name || null, phone, text, period],
            );
            const logId = logRes.rows[0].id;

            // Marcamos notified_at antes de encolar: el envío real puede tardar (cola con
            // pausas anti-baneo) y no queremos que un segundo disparo mientras tanto
            // encole un duplicado. Si el envío luego falla, queda en notification_logs
            // como 'failed' con su error, visible en el panel.
            await this.db.query('UPDATE loans SET notified_at = NOW() WHERE id = $1', [loanId]);

            void this.notificationQueue.enqueue(phone, text, async (success, error) => {
                try {
                    // $1 no se puede reusar en SET status = $1 y en CASE WHEN ... -- Postgres
                    // deduce dos tipos distintos para el mismo parámetro. El booleano
                    // `success` va aparte (ver misma nota en notification-queue.service.ts).
                    await this.db.query(
                        `UPDATE notification_logs
                         SET status = $1, error = $2, sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END
                         WHERE id = $3`,
                        [success ? 'sent' : 'failed', error || null, logId, success],
                    );
                } catch (err) {
                    this.logger.error(`No se pudo actualizar notification_logs ${logId} (plan de préstamo)`, err as Error);
                }
            }, { priority: 'high' , logIds: [logId]});
        } catch (error) {
            this.logger.error(`notifyLoanPlan falló para préstamo ${loanId}`, error as Error);
        }
    }

    // Envío manual puntual: notifica el plan de pago de TODOS los préstamos otorgados
    // en el mes en curso (hora de Ecuador) que aún no fueron avisados (notified_at IS
    // NULL). Pensado para los préstamos que se dieron ANTES de existir el aviso
    // automático -- lo automático solo cubre préstamos nuevos, no re-dispara para los ya
    // creados. Idempotente: notifyLoanPlan marca notified_at, así que volver a llamar no
    // reenvía. Devuelve a quién se le encoló el aviso para poder revisarlo.
    async notifyLoanPlansThisMonth(groupId?: string): Promise<{ notified: Array<{ loanId: string; userId: string; name: string; phone: string }>; skippedNoPhone: Array<{ loanId: string; name: string }> }> {
        // Límites del mes actual en hora de Ecuador (UTC-5, sin horario de verano):
        // inicio = día 1 00:00 Ecuador = 05:00 UTC; fin = mismo del mes siguiente.
        const ecNow = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
        }).formatToParts(new Date());
        const y = Number(ecNow.find(p => p.type === 'year')!.value);
        const m0 = Number(ecNow.find(p => p.type === 'month')!.value) - 1;
        const monthStart = new Date(Date.UTC(y, m0, 1, 5, 0, 0));
        const monthEnd = new Date(Date.UTC(y, m0 + 1, 1, 5, 0, 0));

        const params: any[] = [monthStart, monthEnd];
        let groupFilter = '';
        if (groupId) { params.push(groupId); groupFilter = 'AND l.group_id = $3'; }

        const res = await this.db.query(
            `SELECT l.id, l.user_id, u.first_name, u.telefono
             FROM loans l
             JOIN users u ON u.id = l.user_id
             WHERE l.created_at >= $1 AND l.created_at < $2
               AND l.notified_at IS NULL
               ${groupFilter}
             ORDER BY l.created_at ASC`,
            params,
        );

        const notified: Array<{ loanId: string; userId: string; name: string; phone: string }> = [];
        const skippedNoPhone: Array<{ loanId: string; name: string }> = [];
        for (const row of res.rows) {
            const phone = (row.telefono || '').trim();
            if (!phone) {
                skippedNoPhone.push({ loanId: row.id, name: row.first_name || '' });
                continue;
            }
            // notifyLoanPlan encola de forma independiente y marca notified_at; se espera
            // secuencialmente solo para no abrir muchas conexiones a la vez -- el envío
            // real igual lo serializa la cola con sus pausas anti-baneo.
            await this.notifyLoanPlan(row.id);
            notified.push({ loanId: row.id, userId: row.user_id, name: row.first_name || '', phone });
        }
        return { notified, skippedNoPhone };
    }

    async getLoansByGroup(groupId: string) {
        const query = `
            SELECT 
                -- Si todas las cuotas de este préstamo están pagadas, forzamos status = 'paid'
                CASE 
                    WHEN NOT EXISTS (
                        SELECT 1 
                        FROM charges c
                        WHERE c.loan_id = l.id
                          AND c.status <> 'paid'
                    ) 
                    THEN 'paid'
                    ELSE l.status
                END AS status,
                l.id,
                l.group_id,
                l.user_id,
                l.amount,
                l.original_amount,
                l.interest_rate,
                l.term_months,
                l.notes,
                l.created_at,
                l.updated_at,
                TRIM(CONCAT(u.first_name, ' ', u.middle_name, ' ', u.second_name, ' ', u.second_last_name)) as member_name
            FROM loans l
            JOIN users u ON l.user_id = u.id
            WHERE l.group_id = $1
            ORDER BY l.created_at DESC
        `;
        const res = await this.db.query(query, [groupId]);
        return res.rows;
    }

    // Versión acotada al miembro: solo sus propios préstamos en el grupo, sin exponer
    // datos de otros miembros. Usada por el panel de usuario (Resumen / Mis Préstamos).
    async getLoansByUserInGroup(userId: string, groupId: string) {
        const query = `
            SELECT
                CASE
                    WHEN NOT EXISTS (
                        SELECT 1
                        FROM charges c
                        WHERE c.loan_id = l.id
                          AND c.status <> 'paid'
                    )
                    THEN 'paid'
                    ELSE l.status
                END AS status,
                l.id,
                l.group_id,
                l.user_id,
                l.amount,
                l.original_amount,
                l.interest_rate,
                l.term_months,
                l.notes,
                l.created_at,
                l.updated_at
            FROM loans l
            WHERE l.group_id = $1 AND l.user_id = $2
            ORDER BY l.created_at DESC
        `;
        const res = await this.db.query(query, [groupId, userId]);
        return res.rows;
    }

    async updateLoanStatus(loanId: string, status: 'approved' | 'active' | 'rejected' | 'paid') {
        const query = `
            UPDATE loans 
            SET status = $1, updated_at = NOW() 
            WHERE id = $2 
            RETURNING id
        `;
        const res = await this.db.query(query, [status, loanId]);
        return { success: res.rows.length > 0 };
    }

    async deleteLoan(loanId: string) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');

            const loan = await client.query('SELECT id FROM loans WHERE id = $1 FOR UPDATE', [loanId]);
            if (!loan.rows.length) throw new NotFoundException('Préstamo no encontrado');
            // Borrar las cuotas arrastra en cascada sus voucher_allocations: un préstamo con
            // pagos cobrados desaparecía de los reportes y dejaba comprobantes sin asignar
            // (auditoría 2026-10-28). Solo se elimina un préstamo registrado por error, sin dinero.
            const money = await client.query(
                `SELECT 1 FROM charges c
                  WHERE c.loan_id = $1
                    AND (COALESCE(c.paid_amount, 0) > 0
                         OR EXISTS (SELECT 1 FROM voucher_allocations va WHERE va.charge_id = c.id)
                         OR EXISTS (SELECT 1 FROM internal_transfers it WHERE it.from_charge_id = c.id OR it.to_charge_id = c.id))
                  LIMIT 1`,
                [loanId],
            );
            if (money.rows.length) {
                throw new ConflictException('Este préstamo ya tiene pagos registrados y no se puede eliminar. Si el monto o el plazo están mal, usa Reestructurar.');
            }

            // 1. Cuotas del préstamo (ninguna tiene dinero, verificado arriba)
            await client.query(
                `DELETE FROM charges WHERE loan_id = $1`,
                [loanId]
            );

            // 2. Delete the loan itself
            const res = await client.query(
                `DELETE FROM loans WHERE id = $1 RETURNING id`,
                [loanId]
            );

            await client.query('COMMIT');
            return { success: res.rows.length > 0 };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    async getLiquidity(groupId: string) {
        // Must match the same logic as getMonthlyMetrics in charges.service.ts
        // Available = Total collected (via voucher_allocations, excl adminFee) - Total loans ever disbursed
        // + el neto de internal_transfers (Panel de Suspensión: liquidar ahorro contra
        // deuda) con el mismo filtro adminFee: un traspaso HACIA adminFee no cuenta
        // (misma lógica que un pago real de gestión, que ya está excluido arriba), un
        // traspaso DESDE ahorro (fee/agasajo, nunca adminFee) sí resta -- así la
        // liquidez baja cuando ahorro paga gestión, sin cambiar cuando ahorro paga otra
        // deuda que sí cuenta en liquidez (el crédito al destino y el débito al origen
        // se cancelan).
        const chargesQuery = `
            SELECT (
                (SELECT COALESCE(SUM(va.amount), 0)
                 FROM voucher_allocations va
                 JOIN vouchers v ON va.voucher_id = v.id
                 JOIN charges c ON va.charge_id = c.id
                 WHERE c.group_id = $1 AND c.type != 'adminFee')
                + (SELECT COALESCE(SUM(CASE WHEN to_type != 'adminFee' THEN amount ELSE 0 END), 0)
                     - COALESCE(SUM(CASE WHEN from_type != 'adminFee' THEN amount ELSE 0 END), 0)
                   FROM internal_transfers
                   WHERE group_id = $1)
            ) as total_collected
        `;

        const loansQuery = `
            SELECT COALESCE(SUM(amount), 0) as total_lent
            FROM loans
            WHERE group_id = $1
        `;

        // Invertido en actividades extra (egreso) -- antes NO se restaba aquí, lo que
        // sobreestimaba la liquidez para prestar. Ahora sí, para igualar physicalCash.
        const investedQuery = `
            SELECT COALESCE(SUM(investment_cost), 0) as total_invested
            FROM extra_activities
            WHERE group_id = $1
        `;

        // Neto de movimientos de liquidez no oficiales (modal de Movimientos en Reportes):
        // in suma, out reserva, lo recuperado de un out (paid_amount) vuelve a caja.
        const movementsQuery = `
            SELECT COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE 0 END), 0)
                 - COALESCE(SUM(CASE WHEN type = 'out' THEN amount ELSE 0 END), 0)
                 + COALESCE(SUM(CASE WHEN type = 'out' THEN paid_amount ELSE 0 END), 0)
                 AS movements_net
            FROM liquidity_movements
            WHERE group_id = $1
        `;

        const closeoutPayoutsQuery = `
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM annual_closeout_payouts
            WHERE group_id = $1 AND reversed_at IS NULL
        `;

        const [chargesRes, loansRes, investedRes, movementsRes, payoutsRes] = await Promise.all([
            this.db.query(chargesQuery, [groupId]),
            this.db.query(loansQuery, [groupId]),
            this.db.query(investedQuery, [groupId]),
            this.db.query(movementsQuery, [groupId]),
            this.db.query(closeoutPayoutsQuery, [groupId]),
        ]);

        const totalCollected = Number(chargesRes.rows[0].total_collected || 0);
        const totalLent = Number(loansRes.rows[0].total_lent || 0);
        const totalInvested = Number(investedRes.rows[0].total_invested || 0);
        const movementsNet = Number(movementsRes.rows[0].movements_net || 0);
        const totalPayouts = Number(payoutsRes.rows[0].total || 0);

        // Efectivo disponible en caja (physicalCash), misma fórmula que getMonthlyMetrics.
        return {
            totalPaid: totalCollected,
            totalApproved: totalLent,
            availableLiquidity: Math.max(0, totalCollected - totalLent - totalInvested + movementsNet - totalPayouts)
        };
    }

    async restructureLoan(id: string, newTermMonths: number) {
        // Calculate implementation...
        const client = await this.db.getPool().connect(); // Use pool connection for transaction
        try {
            await client.query('BEGIN');

            const loanRes = await client.query('SELECT * FROM loans WHERE id = $1', [id]);
            if (loanRes.rows.length === 0) throw new NotFoundException('Préstamo no encontrado');
            const loan = loanRes.rows[0];

            // 1. Calculate progress
            // We count fully PAID installments related to this loan. Solo loan_payment
            // (viejo, combinado) o loan_capital (nuevo) -- si contáramos también
            // loan_interest duplicaríamos el conteo de meses pagados en préstamos con
            // capital/interés como cargos separados.
            const paidChargesRes = await client.query(
                `SELECT COUNT(*) as count FROM charges WHERE loan_id = $1 AND status = 'paid' AND type IN ('loan_payment', 'loan_capital')`,
                [id]
            );
            const monthsPaid = parseInt(paidChargesRes.rows[0].count);

            if (newTermMonths <= monthsPaid) {
                throw new BadRequestException('El nuevo plazo debe ser mayor a los meses ya pagados.');
            }

            const schedule = await client.query('SELECT due_date FROM charges WHERE loan_id = $1 ORDER BY due_date LIMIT 1', [id]);
            const paymentDay = schedule.rows[0]?.due_date ? ecuadorYMD(new Date(schedule.rows[0].due_date)).day : 15;

            // 2. Financials
            // Current flat rate logic:
            // Principal/Month = OriginalAmount / OriginalTerm
            // Interest/Month = OriginalAmount * (Rate/100)
            const originalPrincipalPerMonth = parseFloat(loan.original_amount) / parseInt(loan.term_months);
            const principalPaid = originalPrincipalPerMonth * monthsPaid;
            const remainingPrincipal = parseFloat(loan.original_amount) - principalPaid;

            // Solo se borran y regeneran las cuotas 'pending'. Una cuota con abono parcial
            // quedaría viva y el ON CONFLICT le SUMARÍA la cuota nueva del mismo mes,
            // duplicando lo que se le cobra al socio. Se exige resolverla antes.
            const partialRes = await client.query(
                `SELECT period FROM charges WHERE loan_id = $1 AND status = 'partial' ORDER BY period`,
                [id],
            );
            if (partialRes.rows.length) {
                throw new BadRequestException(
                    `El préstamo tiene cuotas con abono parcial (${(partialRes.rows as Array<{ period: string }>).map((r) => r.period).join(', ')}). ` +
                    'Completa ese pago o elimina el comprobante antes de reestructurar.',
                );
            }
            {
                const owner = loan as { created_at: string | Date; group_id: string; user_id: string };
                const base = ecuadorYMD(new Date(owner.created_at));
                const periods = Array.from({ length: newTermMonths - monthsPaid }, (_, k) => {
                    const targetMonth = base.m + monthsPaid + k + 1;
                    return `${base.y + Math.floor(targetMonth / 12)}-${String((targetMonth % 12) + 1).padStart(2, '0')}`;
                });
                await this.assertLoanWithinCycle(client, owner.group_id, periods);
                await this.assertNoOverlappingLoanInstallments(client, owner.group_id, owner.user_id, periods, id);
                // Solo se regeneran las cuotas 'pending'; si en uno de esos meses queda una cuota
                // pagada o condonada (p. ej. interés cobrado o condonado con el capital pendiente),
                // el ON CONFLICT le sumaría la cuota nueva a un cargo ya cerrado.
                const settled = await client.query(
                    `SELECT DISTINCT period FROM charges WHERE loan_id = $1 AND status <> 'pending' AND period = ANY($2::text[]) ORDER BY period`,
                    [id, periods],
                );
                if (settled.rows.length) {
                    throw new BadRequestException(
                        `El préstamo tiene cuotas ya pagadas o condonadas en ${(settled.rows as Array<{ period: string }>).map((r) => r.period).join(', ')}, ` +
                        'meses que la reestructuración volvería a generar. Para un socio que se retira usa Consolidar capital en Suspensión.',
                    );
                }
            }

            // 3. Update Loan Term
            await client.query('UPDATE loans SET term_months = $1, updated_at = NOW() WHERE id = $2', [newTermMonths, id]);

            // 4. Delete future pending charges
            await client.query(
                `DELETE FROM charges WHERE loan_id = $1 AND status = 'pending'`,
                [id]
            );

            // 5. Generate New Schedule
            // New Principal/Month = RemainingPrincipal / (NewTerm - MonthsPaid)
            // New Interest/Month = RemainingPrincipal * (Rate/100) -> Standard re-amortization typically charges interest on remaining balance

            const remainingMonths = newTermMonths - monthsPaid;
            const newPrincipalPerMonth = remainingPrincipal / remainingMonths;
            // Flat Rate: Interest is always calculated on the ORIGINAL amount, not the remaining balance.
            const newInterestPerMonth = parseFloat(loan.original_amount) * (parseFloat(loan.interest_rate) / 100);
            // Igual que createLoan: el capital restante se reparte en centavos y la última cuota
            // absorbe la diferencia, para que el plan sume exacto lo que se debe.
            const newCapitalCents = splitCents(toCents(remainingPrincipal), remainingMonths);
            const newInterestCents = toCents(newInterestPerMonth);

            // Start date logic:
            // If loan started at S, and we paid M months. Next payment is M+1 months from S.
            const loanDate = new Date(loan.created_at);

            for (let i = 1; i <= remainingMonths; i++) {
                const instalmentNumber = monthsPaid + i;
                const base = ecuadorYMD(loanDate);
                const targetMonth = base.m + instalmentNumber;
                const year = base.y + Math.floor(targetMonth / 12);
                const month0 = targetMonth % 12;
                const month = String(month0 + 1).padStart(2, '0');
                const period = `${year}-${month}`;

                // Vencimiento al final del día en Ecuador, ajustado al calendario del mes.
                const dueDate = groupDueDate(year, month0, paymentDay);

                // Capital e interés como cargos independientes -- ver createLoan.
                const chargeQuery = `
                    INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes, loan_id)
                    VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8)
                    ON CONFLICT (group_id, user_id, period, type)
                    DO UPDATE SET amount = charges.amount + EXCLUDED.amount,
                                  notes = charges.notes || ' | ' || EXCLUDED.notes,
                                  loan_id = EXCLUDED.loan_id,
                                  updated_at = NOW()
                `;

                await client.query(chargeQuery, [
                    loan.group_id, loan.user_id, 'loan_capital', fromCents(newCapitalCents[i - 1]).toFixed(2), dueDate, period,
                    `Capital ${instalmentNumber}/${newTermMonths} (R) - Préstamo ${id}`, id
                ]);
                await client.query(chargeQuery, [
                    loan.group_id, loan.user_id, 'loan_interest', fromCents(newInterestCents).toFixed(2), dueDate, period,
                    `Interés ${instalmentNumber}/${newTermMonths} (R) - Préstamo ${id}`, id
                ]);
            }

            await client.query('COMMIT');
            return { success: true, message: 'Loan restructured successfully' };

        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // Panel de Suspensión: condona el interés de un préstamo activo -- el capital
    // pendiente se mantiene exigible. El interés no vive en su propia columna, va
    // sumado dentro de `charges.amount` (capital/mes + interés/mes, ver
    // createLoan), así que "condonar" es reescribir cada cuota loan_payment
    // pendiente/parcial a solo-capital y marcarla `interest_waived` -- esa bandera
    // es la que getGlobalCollections/getMonthlyMetrics/getInterestDistribution
    // (charges.service.ts) usan para dejar de contar ese interés. Cuotas ya
    // pagadas no se tocan: el interés que ya se cobró, se cobró.
    // chargeIds: selección puntual desde el modal de "Interés Préstamos" del Panel
    // de Suspensión -- si se omite, condona todas las cuotas pendientes del
    // préstamo (comportamiento previo, aún usado por otros llamadores si los hay).
    async waiveLoanInterest(loanId: string, performedBy?: string, chargeIds?: string[]) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');

            const loanRes = await client.query('SELECT * FROM loans WHERE id = $1 FOR UPDATE', [loanId]);
            if (loanRes.rows.length === 0) {
                await client.query('ROLLBACK');
                throw new NotFoundException('Préstamo no encontrado');
            }
            const loan = loanRes.rows[0];
            if (!['active', 'approved'].includes(loan.status)) {
                await client.query('ROLLBACK');
                throw new BadRequestException('Solo se puede condonar interés de préstamos activos o aprobados.');
            }

            // Fórmula única: ver loan-math.ts computeLoanSplit
            const capitalPerMonth = roundCents(computeLoanSplit(loan).capitalPerMonth);

            // type IN ('loan_payment', 'loan_interest'): préstamos viejos (capital+interés
            // combinados en un solo cargo) y préstamos nuevos (interés ya es su propio
            // cargo, ver createLoan) -- ambos se pueden condonar con el mismo endpoint.
            const hasChargeFilter = !!chargeIds && chargeIds.length > 0;
            const chargesRes = await client.query(
                `SELECT id, type, amount, paid_amount FROM charges
                 WHERE loan_id = $1 AND type IN ('loan_payment', 'loan_interest') AND status IN ('pending', 'partial')
                 ${hasChargeFilter ? 'AND id = ANY($2::uuid[])' : ''}
                 FOR UPDATE`,
                hasChargeFilter ? [loanId, chargeIds] : [loanId]
            );

            let waivedCount = 0;
            // Snapshot para poder deshacer (Fase 5): amountBefore es lo que hay que
            // restaurar; el resto ("after") es lo que se valida antes de deshacer para
            // detectar si algo cambió sobre esta cuota desde que se condonó.
            const touchedCharges: any[] = [];
            for (const charge of chargesRes.rows) {
                const paidAmount = roundCents(parseFloat(charge.paid_amount || '0'));
                // loan_payment (viejo, combinado): se reescribe a solo-capital, igual que
                // siempre. loan_interest (nuevo, propio): toda la cuota ES interés, se
                // condona a $0 -- el capital vive aparte en su propio cargo, intacto.
                const newAmount = charge.type === 'loan_interest' ? 0 : capitalPerMonth;
                const newStatus = paidAmount >= newAmount ? 'paid' : (paidAmount > 0 ? 'partial' : 'pending');
                await client.query(
                    `UPDATE charges SET amount = $1, interest_waived = true, status = $2, updated_at = NOW() WHERE id = $3`,
                    [newAmount.toFixed(2), newStatus, charge.id]
                );
                touchedCharges.push({
                    id: charge.id,
                    amountBefore: parseFloat(charge.amount),
                    amountAfter: newAmount,
                    statusAfter: newStatus,
                    paidAmountAfter: paidAmount,
                });
                waivedCount++;
            }

            if (touchedCharges.length > 0) {
                await client.query(
                    `INSERT INTO member_action_log (group_id, user_id, action_type, snapshot, performed_by)
                     VALUES ($1, $2, 'waive_interest', $3, $4)`,
                    [loan.group_id, loan.user_id, JSON.stringify({ loanId, charges: touchedCharges }), performedBy || null]
                );
            }

            await client.query('COMMIT');
            return { success: true, waivedCharges: waivedCount, capitalPerMonth };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // Panel de Suspensión, Fase 2: consolida TODO el capital futuro pendiente/parcial
    // de un préstamo en una sola cuota, que se comporta como el agasajo -- si no se
    // paga en el mes de consolidación arrastra al siguiente (MemberPaymentPanel.tsx
    // getChargesByPeriod), admite abonos parciales, y nunca genera multa (checkOverdue
    // en fine-utils.ts ya excluye 'loan_capital' de raíz). Sin esto, un socio que se
    // retira queda con N cuotas de capital sueltas sin un "monto final" único a cobrar.
    // Mismo patrón transaccional que waiveLoanInterest: snapshot de cada cargo antes de
    // borrarlo, para poder deshacer (undoConsolidateLoanCapital en charges.service.ts).
    async consolidateLoanCapital(loanId: string, asOfDate?: string, performedBy?: string) {
        const client = await this.db.getPool().connect();
        try {
            await client.query('BEGIN');

            const loanRes = await client.query('SELECT * FROM loans WHERE id = $1 FOR UPDATE', [loanId]);
            if (loanRes.rows.length === 0) {
                await client.query('ROLLBACK');
                throw new NotFoundException('Préstamo no encontrado');
            }
            const loan = loanRes.rows[0];
            if (!['active', 'approved'].includes(loan.status)) {
                await client.query('ROLLBACK');
                throw new BadRequestException('Solo se puede consolidar capital de préstamos activos o aprobados.');
            }

            // type IN ('loan_payment', 'loan_capital'): igual que waiveLoanInterest, cubre
            // tanto préstamos viejos (combinados) como nuevos (capital ya es su propio
            // cargo). Un loan_payment consolidado pierde también su porción de interés no
            // vencida -- si el admin quiere condonarla en vez de perderla, debe usar
            // "Condonar interés" primero (mismo orden ya sugerido en el panel).
            // SELECT * (no solo columnas puntuales): la fila completa es el snapshot que
            // permite deshacer -- reinsertarla idéntica, con su mismo id, si el admin se
            // equivoca (mismo criterio que deletePendingFeesForMember).
            const chargesRes = await client.query(
                `SELECT * FROM charges
                 WHERE loan_id = $1 AND type IN ('loan_payment', 'loan_capital') AND status IN ('pending', 'partial')
                 FOR UPDATE`,
                [loanId]
            );

            if (chargesRes.rows.length === 0) {
                await client.query('ROLLBACK');
                return { success: true, consolidatedCharges: 0, remainingCapital: 0, chargeId: null };
            }

            // loan_payment (viejo, combinado): solo la porción de capital cuenta para la
            // consolidación -- mismo split que waiveLoanInterest usa para separar interés.
            const capitalPerMonth = roundCents(computeLoanSplit(loan).capitalPerMonth);
            let remainingCapital = 0;
            const deletedCharges: any[] = [];
            for (const charge of chargesRes.rows) {
                const paidAmount = roundCents(parseFloat(charge.paid_amount || '0'));
                const chargeCapital = charge.type === 'loan_capital' ? roundCents(parseFloat(charge.amount)) : capitalPerMonth;
                const capitalPaid = charge.type === 'loan_capital' ? paidAmount : Math.min(paidAmount, capitalPerMonth);
                remainingCapital = roundCents(remainingCapital + Math.max(0, chargeCapital - capitalPaid));
                deletedCharges.push(charge);
            }

            if (remainingCapital <= 0) {
                await client.query('ROLLBACK');
                return { success: true, consolidatedCharges: 0, remainingCapital: 0, chargeId: null };
            }

            // El período/due_date de la cuota consolidada es el de la cuota pendiente MÁS
            // ANTIGUA que se está consolidando -- no "el mes de asOfDate". Ese mes casi
            // siempre está ocupado por la cuota YA PAGADA de este mismo préstamo (la
            // primera cuota, pagada a tiempo, vive en el mismo period+type+user+group que
            // UNIQUE(group_id,user_id,period,type) exige), lo que rompía el INSERT con un
            // 500 -- descubierto probando esto en producción contra un préstamo real. El
            // período de la cuota más antigua PENDIENTE, en cambio, queda libre porque la
            // borramos en la misma transacción.
            const sortedCharges = [...deletedCharges].sort((a, b) => String(a.period).localeCompare(String(b.period)));
            const period = sortedCharges[0].period;
            const dueDate = sortedCharges[0].due_date;

            await client.query(
                `DELETE FROM charges WHERE id = ANY($1::uuid[])`,
                [deletedCharges.map(c => c.id)]
            );

            // Sin ON CONFLICT: si el socio tiene OTRO préstamo con una cuota de capital
            // pendiente en ese mismo período, esto aborta con un error de constraint claro
            // en vez de mezclar silenciosamente el capital de dos préstamos distintos bajo
            // un solo loan_id -- caso raro (dos préstamos activos con cuotas alineadas al
            // mismo mes), se resuelve consolidando ese otro préstamo primero.
            const insertRes = await client.query(
                `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes, loan_id, created_at, updated_at)
                 VALUES ($1, $2, 'loan_capital', $3, $4, $5, 'pending', $6, $7, NOW(), NOW())
                 RETURNING id`,
                [loan.group_id, loan.user_id, remainingCapital.toFixed(2), dueDate, period, 'Capital consolidado (retiro)', loanId]
            );
            const newChargeId = insertRes.rows[0].id;

            await client.query(
                `INSERT INTO member_action_log (group_id, user_id, action_type, snapshot, performed_by)
                 VALUES ($1, $2, 'consolidate_loan_capital', $3, $4)`,
                [loan.group_id, loan.user_id, JSON.stringify({ loanId, deletedCharges, insertedChargeId: newChargeId }), performedBy || null]
            );

            await client.query('COMMIT');
            return { success: true, consolidatedCharges: deletedCharges.length, remainingCapital, chargeId: newChargeId };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }
}
