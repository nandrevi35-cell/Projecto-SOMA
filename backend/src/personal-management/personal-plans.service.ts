// La proyección camina día a día con el interés del banco: parte del saldo del banco (docs/efectivo.md).
import { bankOnlySql } from './personal-cash';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { roundMoney } from '../common/money';
import { ecuadorYMD } from '../notifications/fine-utils';
import { CompletePersonalPlanDto, PersonalPlanDto } from './dto/personal.dto';
import { addDays, fromCents, toCents } from './personal-interest';
import { PersonalInterestService } from './personal-interest.service';
import { MAX_PLANNING_DAYS, paymentOccurrences, PlanFlow, projectPlanning } from './personal-planning';

/** Fila de `personal_plans`; el panel recibe además los campos unidos de categoría y movimiento real. */
export interface PersonalPlanRow {
    id: string;
    user_id: string;
    category_id: string | null;
    kind: 'income' | 'expense';
    amount: string;
    planned_on: string | Date;
    description: string;
    notes: string | null;
    status: 'planned' | 'completed' | 'cancelled';
    transaction_id: string | null;
    category_name?: string | null;
    category_color?: string | null;
    actual_amount?: string | null;
    actual_on?: string | null;
    source?: 'plan' | 'payment';
    resolved_at?: string | Date | null;
}

type PlannedFlowRow = { id: string; kind: 'income' | 'expense'; amount: string; planned_on: string; description: string };
type PaymentRow = { id: string; amount: string; due_on: string; frequency: string; day_of_month: number | null; description: string };

/** De dónde sale cada evento de la proyección: una planificación propia o un pago por realizar. */
interface FlowMeta { source: 'plan' | 'payment'; refId: string; description: string; actionable: boolean; frequency?: string }

/** Último día del mes que está `months` meses después del de `today`. */
function endOfMonthAhead(today: string, months: number): string {
    const [y, m] = today.split('-').map(Number);
    return new Date(Date.UTC(y, m + months, 0)).toISOString().slice(0, 10);
}

function ecuadorDateKey(now = new Date()): string {
    const ec = ecuadorYMD(now);
    return `${ec.y}-${String(ec.m + 1).padStart(2, '0')}-${String(ec.day).padStart(2, '0')}`;
}

function dateKey(value: string | Date): string {
    return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

/** La proyección llega a unos 5 años: una fecha más lejana no se podría mostrar. */
function assertPlannedOnInRange(plannedOn: string) {
    if (plannedOn.slice(0, 10) > addDays(ecuadorDateKey(), MAX_PLANNING_DAYS)) throw new BadRequestException('La fecha planificada está demasiado lejos (máximo unos 5 años)');
}

/**
 * Planificación personal: gastos e ingresos PREVISTOS. Mientras están `planned` no tocan el saldo
 * real (solo el panel de planificación los resta o suma). Al cumplirse se crea el movimiento real
 * en `personal_transactions`, en la misma transacción, y desde ahí sí cuenta en el saldo.
 * Solo dinero personal: el capital de grupos vinculados nunca entra en estos cálculos.
 */
@Injectable()
export class PersonalPlansService {
    constructor(private readonly db: DatabaseService, private readonly interest?: PersonalInterestService) {}

    /**
     * Proyección de todo lo que vas a pagar y recibir: las planificaciones propias y los pagos por
     * realizar (los recurrentes, con cada repetición hasta `until`). Incluye el interés diario si está
     * activo y `withInterest` no es falso. El saldo de partida es SOLO el personal real de hoy; el
     * capital de grupos vinculados solo entra como base del interés cuando la configuración lo incluye.
     *
     * Sin `until`, llega hasta lo último que tiene fecha fija y, si hay pagos recurrentes, al menos
     * hasta fin del mes siguiente. Con `until`, nunca corta antes de lo que tiene fecha fija.
     */
    async getProjection(userId: string, options: { until?: string; withInterest?: boolean } = {}) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        const today = ecuadorDateKey();
        const requested = options.until && /^\d{4}-\d{2}-\d{2}$/.test(options.until) ? options.until : undefined;
        const [balance, planned, payments] = await Promise.all([
            this.db.query(`SELECT p.opening_balance + COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount ELSE -t.amount END), 0) AS balance
                FROM personal_profiles p
                LEFT JOIN personal_transactions t ON t.user_id = p.user_id AND t.voided_at IS NULL AND t.occurred_on <= $2::date AND ${bankOnlySql('t')}
                WHERE p.user_id = $1 GROUP BY p.opening_balance`, [userId, today]),
            this.db.query(`SELECT id, kind, amount, planned_on::text AS planned_on, description FROM personal_plans
                WHERE user_id = $1 AND status = 'planned' ORDER BY planned_on, created_at`, [userId]),
            this.db.query(`SELECT id, amount, due_on::text AS due_on, frequency, day_of_month, description FROM personal_obligations
                WHERE user_id = $1 AND is_active AND kind = 'expense' ORDER BY due_on, created_at`, [userId]),
        ]);
        const personal = Number((balance.rows[0] as { balance?: string } | undefined)?.balance || 0);
        const plannedRows = planned.rows as PlannedFlowRow[];
        const paymentRows = payments.rows as PaymentRow[];

        // Horizonte: lo pedido, pero nunca antes de una fecha fija (planificación o vencimiento actual).
        const fixedDates = [...plannedRows.map((r) => r.planned_on.slice(0, 10)), ...paymentRows.map((r) => r.due_on.slice(0, 10))];
        const hasRecurring = paymentRows.some((r) => r.frequency !== 'one_time');
        const base = requested ?? (hasRecurring ? endOfMonthAhead(today, 1) : today);
        const until = [base, ...fixedDates].reduce((max, d) => (d > max ? d : max), base);

        const flows: PlanFlow[] = [];
        const meta = new Map<string, FlowMeta>();
        for (const row of plannedRows) {
            const id = `plan:${row.id}`;
            flows.push({ id, date: row.planned_on, kind: row.kind, cents: toCents(row.amount) });
            meta.set(id, { source: 'plan', refId: row.id, description: row.description, actionable: true });
        }
        for (const row of paymentRows) {
            paymentOccurrences({ dueOn: row.due_on, frequency: row.frequency, dayOfMonth: row.day_of_month }, today, until).forEach((date, index) => {
                const id = `payment:${row.id}:${date}`;
                flows.push({ id, date, kind: 'expense', cents: toCents(row.amount) });
                // Solo el vencimiento actual se confirma, pospone o elimina; los siguientes son previsión.
                meta.set(id, { source: 'payment', refId: row.id, description: row.description, actionable: index === 0, frequency: row.frequency });
            });
        }

        let interest: Parameters<typeof projectPlanning>[0]['interest'] = null;
        let interestInfo: { enabled: boolean; included: boolean; effectiveRate: number | null; groupCapital: number; fromDate: string | null } =
            { enabled: false, included: false, effectiveRate: null, groupCapital: 0, fromDate: null };
        if (this.interest) {
            const settings = await this.interest.getSettings(userId);
            interestInfo = { ...interestInfo, enabled: settings.enabled, effectiveRate: settings.effectiveRate };
            if (settings.enabled && options.withInterest !== false) {
                // Mismo arranque que la proyección del interés: el primer día que falta por devengar.
                const fromDate = settings.startOn && settings.startOn > addDays(today, 1) ? settings.startOn : addDays(today, 1);
                const [holidays, capital] = await Promise.all([
                    this.interest.holidaySet(),
                    settings.includeGroupCapital ? this.interest.linkedCapital(userId) : Promise.resolve(0),
                ]);
                interest = { annualRate: settings.annualRate, dayBasis: settings.dayBasis, fromDate, extraBaseCents: toCents(capital), holidays };
                interestInfo = { ...interestInfo, included: true, groupCapital: capital, fromDate };
            }
        }

        const projection = projectPlanning({ today, startBalanceCents: toCents(personal), until, interest, flows });
        // Totales del horizonte proyectado: con pagos recurrentes, "todo" no tiene fin.
        const expenseCents = projection.events.filter((e) => e.kind === 'expense').reduce((sum, e) => sum + e.cents, 0);
        const incomeCents = projection.events.filter((e) => e.kind === 'income').reduce((sum, e) => sum + e.cents, 0);
        const knownUntil = interest ? ([...interest.holidays].sort().at(-1) ?? null) : null;
        return {
            today,
            until: projection.until,
            maxUntil: addDays(today, MAX_PLANNING_DAYS),
            personalBalance: fromCents(toCents(personal)),
            plannedExpense: fromCents(expenseCents),
            plannedIncome: fromCents(incomeCents),
            /** Lo que queda libre después de apartar todos los gastos del horizonte. */
            available: fromCents(toCents(personal) - expenseCents),
            /** Saldo final sin interés: real − gastos + ingresos del horizonte. */
            projectedWithoutInterest: fromCents(toCents(personal) - expenseCents + incomeCents),
            interest: { ...interestInfo, total: fromCents(projection.totalInterestCents), approximate: Boolean(interest) && (knownUntil === null || projection.until > knownUntil) },
            endBalance: fromCents(projection.endBalanceCents),
            lowest: { date: projection.lowest.date, balance: fromCents(projection.lowest.balanceCents) },
            firstShortfall: projection.firstShortfall ? { date: projection.firstShortfall.date, balance: fromCents(projection.firstShortfall.balanceCents) } : null,
            events: projection.events.map((e) => ({
                id: e.id, ...meta.get(e.id)!, plannedOn: e.plannedOn, appliedOn: e.appliedOn, overdue: e.overdue, kind: e.kind,
                amount: fromCents(e.cents), interestBefore: fromCents(e.interestBeforeCents), balanceAfter: fromCents(e.balanceAfterCents),
            })),
            points: projection.points.map((p) => ({ date: p.date, balance: fromCents(p.balanceCents) })),
            months: projection.months.map((m) => ({
                month: m.month, income: fromCents(m.incomeCents), expense: fromCents(m.expenseCents), interest: fromCents(m.interestCents), endBalance: fromCents(m.endBalanceCents),
            })),
        };
    }

    /**
     * Lo planificado (cualquier fecha) y el historial: los 50 últimos cumplidos/cancelados, junto con los
     * pagos por realizar ya confirmados (llegan con `source = 'payment'`), del más reciente al más antiguo.
     */
    async listForDashboard(userId: string) {
        const [plans, payments] = await Promise.all([
            this.db.query(`
            (SELECT p.*, 'plan' AS source, COALESCE(p.completed_at, p.cancelled_at) AS resolved_at, c.name AS category_name, c.color AS category_color,
                    t.amount AS actual_amount, t.occurred_on::text AS actual_on
               FROM personal_plans p
               LEFT JOIN personal_categories c ON c.id = p.category_id
               LEFT JOIN personal_transactions t ON t.id = p.transaction_id
              WHERE p.user_id = $1 AND p.status = 'planned')
            UNION ALL
            (SELECT p.*, 'plan' AS source, COALESCE(p.completed_at, p.cancelled_at) AS resolved_at, c.name AS category_name, c.color AS category_color,
                    t.amount AS actual_amount, t.occurred_on::text AS actual_on
               FROM personal_plans p
               LEFT JOIN personal_categories c ON c.id = p.category_id
               LEFT JOIN personal_transactions t ON t.id = p.transaction_id
              WHERE p.user_id = $1 AND p.status <> 'planned'
              ORDER BY COALESCE(p.completed_at, p.cancelled_at) DESC
              LIMIT 50)`, [userId]),
            this.db.query(`SELECT op.id, 'payment' AS source, 'expense' AS kind, op.amount, op.due_on::text AS planned_on, o.description,
                    'completed' AS status, op.transaction_id, op.paid_at AS resolved_at, t.amount AS actual_amount, t.occurred_on::text AS actual_on
               FROM personal_obligation_payments op
               JOIN personal_obligations o ON o.id = op.obligation_id
               JOIN personal_transactions t ON t.id = op.transaction_id AND t.voided_at IS NULL
              WHERE o.user_id = $1
              ORDER BY op.paid_at DESC
              LIMIT 50`, [userId]),
        ]);
        const rows = [...(plans.rows as PersonalPlanRow[]), ...(payments.rows as PersonalPlanRow[])];
        const open = rows.filter((r) => r.status === 'planned');
        const resolved = rows.filter((r) => r.status !== 'planned')
            .sort((a, b) => new Date(b.resolved_at ?? 0).getTime() - new Date(a.resolved_at ?? 0).getTime())
            .slice(0, 50);
        return [...open, ...resolved];
    }

    private async assertProfileAndCategory(userId: string, dto: PersonalPlanDto) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        if (dto.categoryId) {
            const category = await this.db.query('SELECT 1 FROM personal_categories WHERE id = $1 AND user_id = $2 AND kind = $3', [dto.categoryId, userId, dto.kind]);
            if (!category.rowCount) throw new BadRequestException('La categoría no corresponde a este usuario o tipo de movimiento');
        }
    }

    async create(userId: string, dto: PersonalPlanDto, actor: string) {
        await this.assertProfileAndCategory(userId, dto);
        assertPlannedOnInRange(dto.plannedOn);
        const result = await this.db.query(`INSERT INTO personal_plans
            (user_id, category_id, kind, amount, planned_on, description, notes, created_by, updated_by)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *`,
            [userId, dto.categoryId || null, dto.kind, roundMoney(dto.amount), dto.plannedOn.slice(0, 10), dto.description.trim(), dto.notes?.trim() || null, actor]);
        return result.rows[0] as PersonalPlanRow;
    }

    async update(userId: string, planId: string, dto: PersonalPlanDto, actor: string) {
        await this.assertProfileAndCategory(userId, dto);
        assertPlannedOnInRange(dto.plannedOn);
        const result = await this.db.query(`UPDATE personal_plans
            SET category_id = $3, kind = $4, amount = $5, planned_on = $6, description = $7, notes = $8, updated_by = $9, updated_at = NOW()
            WHERE id = $1 AND user_id = $2 AND status = 'planned' RETURNING *`,
            [planId, userId, dto.categoryId || null, dto.kind, roundMoney(dto.amount), dto.plannedOn.slice(0, 10), dto.description.trim(), dto.notes?.trim() || null, actor]);
        if (!result.rowCount) throw new BadRequestException('Esta planificación ya fue cumplida, cancelada o no existe. Actualiza la página.');
        return result.rows[0] as PersonalPlanRow;
    }

    /**
     * Marca la planificación como cumplida y registra el movimiento real. El monto y la fecha reales
     * pueden diferir de lo planificado (se pagó otro valor u otro día). El bloqueo de la fila hace que
     * un doble clic no registre el movimiento dos veces: el segundo intento ya ve `completed`.
     */
    async complete(userId: string, planId: string, dto: CompletePersonalPlanDto, actor: string) {
        const today = ecuadorDateKey();
        const occurredOn = (dto.occurredOn || today).slice(0, 10);
        if (occurredOn > today) throw new BadRequestException('La fecha real no puede estar en el futuro');
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const found = await client.query('SELECT * FROM personal_plans WHERE id = $1 AND user_id = $2 FOR UPDATE', [planId, userId]);
            if (!found.rowCount) throw new NotFoundException('Planificación no encontrada');
            const plan = found.rows[0] as PersonalPlanRow;
            if (plan.status !== 'planned') throw new BadRequestException('Esta planificación ya fue cumplida o cancelada. Actualiza la página.');
            const amount = roundMoney(dto.amount ?? plan.amount);
            if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Ingresa un monto válido');
            const plannedNote = `Planificado para el ${dateKey(plan.planned_on)}`;
            const notes = dto.notes?.trim() ? `${dto.notes.trim()} · ${plannedNote}` : plannedNote;
            const tx = await client.query(`INSERT INTO personal_transactions (user_id, category_id, kind, amount, occurred_on, description, notes, created_by)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [userId, plan.category_id, plan.kind, amount, occurredOn, plan.description, notes, actor]);
            const transactionId = (tx.rows[0] as { id: string }).id;
            await client.query(`UPDATE personal_plans
                SET status = 'completed', transaction_id = $2, completed_at = NOW(), completed_by = $3, updated_at = NOW()
                WHERE id = $1`, [planId, transactionId, actor]);
            await client.query('COMMIT');
            return { success: true, transaction_id: transactionId };
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    async cancel(userId: string, planId: string, actor: string) {
        const result = await this.db.query(`UPDATE personal_plans
            SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = $3, updated_at = NOW()
            WHERE id = $1 AND user_id = $2 AND status = 'planned' RETURNING id`, [planId, userId, actor]);
        if (!result.rowCount) throw new BadRequestException('Esta planificación ya fue cumplida, cancelada o no existe. Actualiza la página.');
        return { success: true };
    }
}
