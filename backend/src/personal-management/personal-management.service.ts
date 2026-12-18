import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { CreateCategoryDto, CreateObligationDto, CreatePersonalLoanDto, CreatePersonalLoanPaymentDto, CreateProfileDto, CreateTransactionDto } from './dto/personal.dto';
import { CreateRecurrenceDto, LinkGroupDto, SetPersonalCategoryBudgetDto } from './dto/personal.dto';
import { ChargesReportsService } from '../charges/charges-reports.service';
import { ecuadorYMD } from '../notifications/fine-utils';
import { PersonalInterestService } from './personal-interest.service';
import { PersonalPlansService } from './personal-plans.service';
import { PersonalGoalsService } from './personal-goals.service';
import { nextPersonalObligationDueDate } from './personal-planning';
import { rowsOf } from '../capital/group-cash';
import { listSomaFineMovements } from '../capital/soma-fines';
import { fromCents, roundMoney, toCents } from '../common/money';
import { CashStatementService } from '../charges/cash-statement.service';
import { buildAccountStatement } from './account-statement';
import { accountSql, bankOnlySql, cashEnabledSql, cashOpeningSql, notTransferSql, transferDescription, transferLegs, type TransferDirection } from './personal-cash';
import { randomUUID } from 'crypto';

const DEFAULT_CATEGORIES = [
    ['income', 'Sueldo', '#059669'], ['income', 'Ingreso adicional', '#0284c7'],
    ['expense', 'Hogar', '#f59e0b'], ['expense', 'Alimentación', '#ef4444'],
    ['expense', 'Transporte', '#8b5cf6'], ['expense', 'Servicios', '#0ea5e9'], ['expense', 'Otros', '#64748b'],
];

// Vive en el módulo puro de planificación (la proyección expande con ella los pagos recurrentes).
export { nextPersonalObligationDueDate };

function ecuadorDateKey(now = new Date()): string {
    const ec = ecuadorYMD(now);
    return `${ec.y}-${String(ec.m + 1).padStart(2, '0')}-${String(ec.day).padStart(2, '0')}`;
}

function rejectFutureDate(value: string, label: string): void {
    if (value.slice(0, 10) > ecuadorDateKey()) throw new BadRequestException(`${label} no puede estar en el futuro`);
}

@Injectable()
export class PersonalManagementService {
    constructor(private readonly db: DatabaseService, private readonly reports: ChargesReportsService, private readonly interest?: PersonalInterestService, private readonly plans?: PersonalPlansService, private readonly goals?: PersonalGoalsService, private readonly cashStatement?: CashStatementService) {}

    /**
     * Estado de cuenta de los Fondos de SOMA (docs/multas-al-fondo-soma.md): cada multa de los grupos
     * vinculados con la opción encendida, como un ingreso, con el saldo que dejó (en centavos, del
     * más antiguo al más reciente). No toca el dinero propio: es dinero de SOMA.
     */
    private async somaFundMovements(groups: { id: string; name: string }[]) {
        const lists = await Promise.all(groups.map(async (group) =>
            (await listSomaFineMovements(this.db, group.id)).map((m) => ({ ...m, groupId: group.id, groupName: group.name }))));
        let balance = 0;
        return lists.flat()
            .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
            .map((m) => {
                balance += toCents(m.amount);
                return { ...m, balanceAfter: fromCents(balance) };
            });
    }

    /**
     * Estado de cuenta de la cuenta del banco (`account-statement.ts`): lo personal y la caja de los
     * grupos vinculados, con el saldo de toda la cuenta. null sin grupos vinculados (entonces el
     * estado de cuenta personal ya es el de la cuenta).
     */
    private async accountStatement(userId: string, openingBalance: number | string, groups: { id: string; name: string }[], month: string, historySince: string) {
        if (!groups.length || !this.cashStatement) return null;
        const cash = this.cashStatement;
        const [personal, entries] = await Promise.all([
            this.db.query(`SELECT id, to_char(occurred_on, 'YYYY-MM-DD') AS day, CASE WHEN kind = 'income' THEN amount ELSE -amount END AS amount
                FROM personal_transactions x WHERE user_id = $1 AND voided_at IS NULL AND ${bankOnlySql('x')} ORDER BY occurred_on, created_at, id`, [userId]),
            Promise.all(groups.map((group) => cash.allEntries(group.id))),
        ]);
        return buildAccountStatement({
            openingBalance,
            personal: rowsOf<{ id: string; day: string; amount: string }>(personal),
            groups: groups.map((group, i) => ({ id: group.id, name: group.name, entries: entries[i] })),
            month,
            historySince,
        });
    }

    async listProfiles() {
        const result = await this.db.query(`
            SELECT u.id, u.first_name, u.second_name AS last_name, u.second_last_name, u.telefono, p.opening_balance, p.opening_balance_date,
              p.created_at, COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount ELSE -t.amount END), 0) + p.opening_balance + ${cashOpeningSql('p')} AS balance
            FROM personal_profiles p JOIN users u ON u.id = p.user_id
            LEFT JOIN personal_transactions t ON t.user_id = p.user_id AND t.voided_at IS NULL
              AND t.occurred_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date
            WHERE p.is_active = true
            GROUP BY u.id, u.first_name, u.second_name, u.second_last_name, u.telefono, p.user_id, p.opening_balance, p.opening_balance_date, p.created_at
            ORDER BY u.first_name, u.second_name`);
        return result.rows;
    }

    async createProfile(userId: string, dto: CreateProfileDto) {
        rejectFutureDate(dto.openingBalanceDate, 'La fecha inicial');
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const user = await client.query('SELECT id FROM users WHERE id = $1', [userId]);
            if (!user.rowCount) throw new NotFoundException('Usuario no encontrado');
            const profile = await client.query(`INSERT INTO personal_profiles (user_id, opening_balance, opening_balance_date)
                VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE
                SET opening_balance = EXCLUDED.opening_balance, opening_balance_date = EXCLUDED.opening_balance_date,
                    is_active = true, updated_at = NOW()
                RETURNING *`, [userId, dto.openingBalance, dto.openingBalanceDate]);
            for (const [kind, name, color] of DEFAULT_CATEGORIES) {
                await client.query(`INSERT INTO personal_categories (user_id, kind, name, color) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, kind, name) DO NOTHING`, [userId, kind, name, color]);
            }
            await client.query('COMMIT');
            return profile.rows[0];
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    /** Banco y efectivo hasta hoy (Ecuador): el «Dinero propio». */
    private async ownBalances(userId: string, bankOpening: unknown, cashOpening: unknown) {
        const total = await this.db.query(`SELECT COALESCE(SUM(CASE WHEN ${bankOnlySql('x')} THEN (CASE WHEN kind = 'income' THEN amount ELSE -amount END) END), 0) AS net,
                COALESCE(SUM(CASE WHEN NOT ${bankOnlySql('x')} THEN (CASE WHEN kind = 'income' THEN amount ELSE -amount END) END), 0) AS cash_net
            FROM personal_transactions x WHERE user_id = $1 AND voided_at IS NULL AND occurred_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date`, [userId]);
        const totals = rowsOf<{ net?: string; cash_net?: string }>(total)[0] ?? {};
        const bankBalance = roundMoney(Number(bankOpening || 0) + Number(totals.net || 0));
        const cashBalance = roundMoney(Number(cashOpening || 0) + Number(totals.cash_net || 0));
        return { bankBalance, cashBalance, personalBalance: roundMoney(bankBalance + cashBalance) };
    }

    /**
     * Solo el saldo propio, para la tarjeta de «Mis grupos» y saber si tiene la gestión habilitada
     * (404 si no): sin el panel entero (grupos, estado de cuenta, interés…), que es mucho más pesado.
     */
    async getBalance(userId: string) {
        const profile = await this.db.query(`SELECT p.opening_balance, ${cashOpeningSql('p')} AS cash_opening_balance FROM personal_profiles p WHERE p.user_id = $1 AND p.is_active`, [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        const row = rowsOf<{ opening_balance: string | null; cash_opening_balance: string | null }>(profile)[0];
        const { personalBalance } = await this.ownBalances(userId, row.opening_balance, row.cash_opening_balance);
        return { personal_balance: personalBalance };
    }

    async getDashboard(userId: string, month?: string) {
        const ec = ecuadorYMD(new Date());
        const currentPeriod = `${ec.y}-${String(ec.m + 1).padStart(2, '0')}`;
        const period = month && /^\d{4}-\d{2}$/.test(month) ? month : currentPeriod;
        const profile = await this.db.query(`SELECT p.*, ${cashEnabledSql('p')} AS cash_enabled, ${cashOpeningSql('p')} AS cash_opening_balance, u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name, u.telefono FROM personal_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1 AND p.is_active`, [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        const opening = rowsOf<{ opening_balance: string | null; opening_balance_date: string | Date | null }>(profile)[0];
        const openingBalance = opening.opening_balance ?? 0;
        // Efectivo (docs/efectivo.md): su propio saldo inicial; el banco sigue con el suyo.
        const cashOpening = rowsOf<{ cash_opening_balance: string | null }>(profile)[0].cash_opening_balance ?? 0;
        // Seis meses de historia del saldo (el mes actual y los cinco anteriores), sin ir antes del saldo inicial.
        const historyStart = new Date(Date.UTC(ec.y, ec.m - 5, 1)).toISOString().slice(0, 10);
        const openingRaw = opening.opening_balance_date;
        const openingDate = openingRaw instanceof Date ? openingRaw.toISOString().slice(0, 10) : String(openingRaw ?? '').slice(0, 10);
        const historySince = /^\d{4}-\d{2}-\d{2}$/.test(openingDate) && openingDate > historyStart ? openingDate : historyStart;
        const [summary, transactions, statementTotals, balanceHistory, categories, linked, recurrences, recurrenceHistory, obligations, loans, descriptions, budgets] = await Promise.all([
            this.db.query(`SELECT COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount ELSE 0 END), 0) AS income, COALESCE(SUM(CASE WHEN t.kind = 'expense' AND NOT EXISTS (SELECT 1 FROM personal_loans l WHERE l.loan_transaction_id = t.id) THEN t.amount ELSE 0 END), 0) AS expense, COALESCE(SUM(CASE WHEN t.kind = 'expense' AND EXISTS (SELECT 1 FROM personal_loans l WHERE l.loan_transaction_id = t.id) THEN t.amount ELSE 0 END), 0) AS loaned, COALESCE(SUM(CASE WHEN t.kind = 'income' AND EXISTS (SELECT 1 FROM personal_loan_payments lp WHERE lp.transaction_id = t.id) THEN t.amount ELSE 0 END), 0) AS loan_recovered, (SELECT COALESCE(SUM(o.amount), 0) FROM personal_obligations o WHERE o.user_id = $1 AND o.is_active AND to_char(o.due_on, 'YYYY-MM') = $2 AND o.kind = 'expense') AS pending_expenses FROM personal_transactions t WHERE t.user_id = $1 AND t.voided_at IS NULL AND ${notTransferSql('t')} AND to_char(t.occurred_on, 'YYYY-MM') = $2`, [userId, period]),
            // Como un estado de cuenta del banco: cada movimiento trae el saldo personal que dejó
            // (`balance_after`). La suma acumulada se hace sobre TODO el historial (en NUMERIC, exacta)
            // y recién después se filtra el mes; el orden es el mismo con el que se listan, invertido.
            // Con efectivo, cada cuenta lleva su propio saldo: el del banco y el del efectivo.
            this.db.query(`WITH running AS (
                    SELECT id, CASE WHEN ${accountSql('x')} = 'cash' THEN $4::numeric ELSE $3::numeric END
                        + SUM(CASE WHEN kind = 'income' THEN amount ELSE -amount END)
                        OVER (PARTITION BY ${accountSql('x')} ORDER BY occurred_on, created_at, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance_after
                    FROM personal_transactions x WHERE user_id = $1 AND voided_at IS NULL)
                SELECT t.*, ${accountSql('t')} AS account, (to_jsonb(t) ->> 'transfer_id') AS transfer_id, r.balance_after, c.name AS category_name, c.color AS category_color, l.id AS loan_id, lp.loan_id AS repayment_loan_id, op.obligation_id, ia.id AS interest_accrual_id, ia.days AS interest_days, ia.base_balance AS interest_base, ia.bank_amount AS interest_bank_amount
                FROM personal_transactions t JOIN running r ON r.id = t.id LEFT JOIN personal_categories c ON c.id = t.category_id LEFT JOIN personal_loans l ON l.loan_transaction_id = t.id LEFT JOIN personal_loan_payments lp ON lp.transaction_id = t.id LEFT JOIN personal_obligation_payments op ON op.transaction_id = t.id LEFT JOIN personal_interest_accruals ia ON ia.transaction_id = t.id
                WHERE t.user_id = $1 AND t.voided_at IS NULL AND to_char(t.occurred_on, 'YYYY-MM') = $2
                ORDER BY t.occurred_on DESC, t.created_at DESC, t.id DESC`, [userId, period, openingBalance, cashOpening]),
            // Saldo personal al empezar y al cerrar el mes consultado (cabecera del estado de cuenta).
            // El estado de cuenta es el del banco; el efectivo lleva sus propios saldos.
            this.db.query(`SELECT $3::numeric + COALESCE(SUM(CASE WHEN acct = 'bank' AND occurred_on < $2::date THEN signed END), 0) AS month_start,
                    $3::numeric + COALESCE(SUM(CASE WHEN acct = 'bank' AND occurred_on < ($2::date + INTERVAL '1 month') THEN signed END), 0) AS month_end,
                    $4::numeric + COALESCE(SUM(CASE WHEN acct = 'cash' AND occurred_on < $2::date THEN signed END), 0) AS cash_month_start,
                    $4::numeric + COALESCE(SUM(CASE WHEN acct = 'cash' AND occurred_on < ($2::date + INTERVAL '1 month') THEN signed END), 0) AS cash_month_end
                FROM (SELECT occurred_on, ${accountSql('x')} AS acct, CASE WHEN kind = 'income' THEN amount ELSE -amount END AS signed
                      FROM personal_transactions x WHERE user_id = $1 AND voided_at IS NULL) t`, [userId, `${period}-01`, openingBalance, cashOpening]),
            // Saldo personal al cierre de cada día con movimientos, desde hace 6 meses: la gráfica del saldo.
            this.db.query(`WITH days AS (
                    SELECT occurred_on AS day, SUM(CASE WHEN kind = 'income' THEN amount ELSE -amount END) AS net
                    FROM personal_transactions x WHERE user_id = $1 AND voided_at IS NULL AND ${bankOnlySql('x')} GROUP BY occurred_on),
                cumulative AS (SELECT day, $3::numeric + SUM(net) OVER (ORDER BY day) AS balance FROM days)
                SELECT to_char($2::date, 'YYYY-MM-DD') AS date, $3::numeric + COALESCE((SELECT SUM(net) FROM days WHERE day < $2::date), 0) AS balance, 0 AS ord
                UNION ALL
                SELECT to_char(day, 'YYYY-MM-DD'), balance, 1 FROM cumulative WHERE day >= $2::date
                ORDER BY date, ord`, [userId, historySince, openingBalance]),
            this.db.query(`SELECT * FROM personal_categories WHERE user_id = $1 ORDER BY kind, name`, [userId]),
            this.db.query(`SELECT g.id, g.name, g.slug, l.created_at FROM personal_group_links l JOIN savings_groups g ON g.id = l.group_id WHERE l.user_id = $1 ORDER BY g.name`, [userId]),
            this.db.query(`SELECT r.*, c.name AS category_name FROM personal_recurrences r LEFT JOIN personal_categories c ON c.id = r.category_id WHERE r.user_id = $1 AND r.is_active ORDER BY r.description, r.start_on`, [userId]),
            this.db.query(`SELECT h.*, r.description, r.kind, r.frequency, r.amount, r.start_on,
                COALESCE(NULLIF(CONCAT_WS(' ', actor_user.first_name, actor_user.middle_name, actor_user.second_name, actor_user.second_last_name), ''), 'Administrador') AS actor_name
                FROM personal_recurrence_history h
                JOIN personal_recurrences r ON r.id = h.recurrence_id
                LEFT JOIN users actor_user ON actor_user.id::text = h.actor
                WHERE h.user_id = $1
                ORDER BY h.occurred_at DESC, h.id DESC`, [userId]),
            this.db.query(`SELECT o.*, c.name AS category_name, (o.due_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date AND (o.remind_after IS NULL OR o.remind_after <= NOW())) AS reminder_due FROM personal_obligations o LEFT JOIN personal_categories c ON c.id = o.category_id WHERE o.user_id = $1 AND o.is_active ORDER BY o.due_on, lower(o.description), o.description`, [userId]),
            this.db.query(`SELECT l.*, ((EXTRACT(DAY FROM (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date) IN (10,20) OR (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date = (date_trunc('month', (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date) + INTERVAL '1 month - 1 day')::date) AND (l.reminder_on IS NULL OR l.reminder_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date)) AS reminder_due, COALESCE(json_agg(json_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'notes', p.notes) ORDER BY p.paid_on DESC) FILTER (WHERE p.id IS NOT NULL), '[]') AS payments FROM personal_loans l LEFT JOIN personal_loan_payments p ON p.loan_id = l.id WHERE l.user_id = $1 AND l.status = 'active' GROUP BY l.id ORDER BY l.reminder_on NULLS LAST, l.lent_on`, [userId]),
            this.db.query(`SELECT description FROM (SELECT description FROM personal_transactions WHERE user_id = $1 UNION SELECT description FROM personal_recurrences WHERE user_id = $1 UNION SELECT description FROM personal_obligations WHERE user_id = $1) d ORDER BY lower(description), description`, [userId]),
            this.db.query(`SELECT b.id, b.category_id, b.period, b.amount, c.name AS category_name, c.color AS category_color
                FROM personal_category_budgets b
                JOIN personal_categories c ON c.id = b.category_id
                WHERE b.user_id = $1 AND b.period = $2
                ORDER BY lower(c.name), c.name`, [userId, period]),
        ]);
        const linkedGroups = await Promise.all(rowsOf<{ id: string; name: string; slug?: string }>(linked).map(async (group) => {
            const metrics = await this.reports.getMonthlyMetrics(group.id, currentPeriod);
            // El panel de Reportes etiqueta como "Capital disponible" al efectivo físico
            // (recaudado - prestado - actividades + movimientos). `availableLiquidity`
            // también suma el saldo pendiente de préstamos y representa patrimonio,
            // por lo que no debe incorporarse como dinero disponible del administrador.
            // Multas al Fondo SOMA (docs/multas-al-fondo-soma.md): ya no son caja del grupo; se
            // muestran aparte como «Fondos de SOMA».
            return { ...group, capital_available: metrics.global.physicalCash, soma_fund: metrics.global.somaFinesAllTime || 0 };
        }));
        // «Dinero propio» = banco + efectivo (docs/efectivo.md). El interés y el estado de cuenta
        // solo ven el banco; las metas ven los dos.
        const { bankBalance, cashBalance, personalBalance } = await this.ownBalances(userId, profile.rows[0].opening_balance, cashOpening);
        const linkedCapital = linkedGroups.reduce((sum, group) => sum + Number(group.capital_available || 0), 0);
        const somaFund = linkedGroups.reduce((sum, group) => sum + Number(group.soma_fund || 0), 0);
        const [somaFundMovements, accountStatement] = await Promise.all([
            this.somaFundMovements(linkedGroups),
            this.accountStatement(userId, openingBalance, linkedGroups, period, historySince),
        ]);
        // Interés de la cuenta flexible: se pasa el capital ya calculado para no consultarlo dos veces.
        // No es fatal: si el interés falla (p. ej. la migración aún no se aplicó tras un despliegue), la
        // gestión personal debe seguir funcionando sin ese bloque.
        let interest = null;
        if (this.interest) {
            try { interest = await this.interest.getOverview(userId, { linkedCapital: linkedCapital + somaFund }); }
            catch (error) { console.error('[personal] No se pudo cargar el interés:', (error as Error).message); }
        }
        // Igual que el interés: si la tabla de planificación aún no existe (la migración se aplica a mano
        // después del despliegue), el resto de la gestión personal sigue funcionando y `plans` llega null.
        let plans = null;
        if (this.plans) {
            try { plans = await this.plans.listForDashboard(userId); }
            catch (error) { console.error('[personal] No se pudo cargar la planificación:', (error as Error).message); }
        }
        const statementRow = rowsOf<{ month_start: string; month_end: string; cash_month_start: string; cash_month_end: string }>(statementTotals)[0];
        const cashEnabled = Boolean(rowsOf<{ cash_enabled: boolean }>(profile)[0].cash_enabled);
        // Metas de ahorro: igual de opcionales (si la migración aún no se aplicó, llegan null).
        let goals = null;
        if (this.goals) {
            try { goals = await this.goals.listForDashboard(userId, personalBalance); }
            catch (error) { console.error('[personal] No se pudieron cargar las metas:', (error as Error).message); }
        }
        return { profile: profile.rows[0], month: period, interest, plans, goals, summary: { ...summary.rows[0], personal_balance: personalBalance, bank_balance: bankBalance, cash_balance: cashBalance, cash_enabled: cashEnabled, linked_capital: linkedCapital, soma_fund: somaFund, balance: personalBalance + linkedCapital + somaFund }, soma_fund_movements: somaFundMovements, account_statement: accountStatement, statement: { month_start: statementRow?.month_start ?? null, month_end: statementRow?.month_end ?? null }, cash_statement: cashEnabled ? { month_start: statementRow?.cash_month_start ?? null, month_end: statementRow?.cash_month_end ?? null } : null, balance_history: balanceHistory.rows, transactions: transactions.rows, categories: categories.rows, linked_groups: linkedGroups, recurrences: recurrences.rows, recurrence_history: recurrenceHistory.rows, obligations: obligations.rows, loans: loans.rows, descriptions: descriptions.rows.map(row => row.description), budgets: budgets.rows };
    }

    async createTransaction(userId: string, dto: CreateTransactionDto, actor: string) {
        rejectFutureDate(dto.occurredOn, 'La fecha del movimiento');
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        if (dto.categoryId) {
            const category = await this.db.query('SELECT 1 FROM personal_categories WHERE id = $1 AND user_id = $2 AND kind = $3', [dto.categoryId, userId, dto.kind]);
            if (!category.rowCount) throw new BadRequestException('La categoría no corresponde a este usuario o tipo de movimiento');
        }
        type Row = Record<string, unknown> & { id: string };
        // Efectivo (docs/efectivo.md): solo con la migración aplicada y el efectivo activado.
        const account = dto.account === 'cash' ? 'cash' : 'bank';
        if (account === 'cash') await this.assertCashEnabled(this.db, userId);
        const columns = ['user_id', 'category_id', 'kind', 'amount', 'occurred_on', 'description', 'notes', 'created_by'];
        const values: unknown[] = [userId, dto.categoryId || null, dto.kind, dto.amount, dto.occurredOn, dto.description.trim(), dto.notes?.trim() || null, actor];
        if (account === 'cash') { columns.push('account'); values.push('cash'); }
        const placeholders = (list: unknown[]) => list.map((_, i) => `$${i + 1}`).join(',');
        // Un movimiento anotado sin internet en la app llega con su `requestId`: si el envío se
        // repite, se devuelve el que ya existe (migración 1789320000000; antes de aplicarla se
        // inserta como siempre).
        if (dto.requestId && await this.hasTransactionRequestId()) {
            const withRequest = [...values, dto.requestId];
            const inserted = await this.db.query(`INSERT INTO personal_transactions (${[...columns, 'request_id'].join(', ')})
                VALUES (${placeholders(withRequest)})
                ON CONFLICT (user_id, request_id) WHERE request_id IS NOT NULL DO NOTHING
                RETURNING *`, withRequest);
            if (inserted.rowCount) return rowsOf<Row>(inserted)[0];
            const existing = await this.db.query('SELECT * FROM personal_transactions WHERE user_id = $1 AND request_id = $2', [userId, dto.requestId]);
            return rowsOf<Row>(existing)[0];
        }
        const result = await this.db.query(`INSERT INTO personal_transactions (${columns.join(', ')}) VALUES (${placeholders(values)}) RETURNING *`, values);
        return rowsOf<Row>(result)[0];
    }

    private cashColumnsReady = false;

    /** ¿Ya está la migración del efectivo? Solo se recuerda el «sí». */
    private async hasCashColumns(): Promise<boolean> {
        if (this.cashColumnsReady) return true;
        const result = await this.db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'personal_profiles' AND column_name = 'cash_enabled'`);
        this.cashColumnsReady = (result.rowCount ?? 0) > 0;
        return this.cashColumnsReady;
    }

    private async assertCashEnabled(db: { query: DatabaseService['query'] }, userId: string, lock = false) {
        if (!(await this.hasCashColumns())) throw new BadRequestException('El efectivo todavía no está disponible.');
        const profile = await db.query(`SELECT cash_enabled FROM personal_profiles WHERE user_id = $1 AND is_active${lock ? ' FOR UPDATE' : ''}`, [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        if (!rowsOf<{ cash_enabled: boolean }>(profile)[0].cash_enabled) throw new BadRequestException('Primero activa el efectivo en tu gestión personal.');
    }

    /** Saldo de hoy en efectivo, en centavos. */
    private async cashBalanceCents(db: { query: DatabaseService['query'] }, userId: string): Promise<number> {
        const result = await db.query(`SELECT p.cash_opening_balance AS opening,
                COALESCE((SELECT SUM(CASE WHEN kind = 'income' THEN amount ELSE -amount END) FROM personal_transactions
                    WHERE user_id = p.user_id AND voided_at IS NULL AND account = 'cash'
                      AND occurred_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date), 0) AS net
            FROM personal_profiles p WHERE p.user_id = $1`, [userId]);
        const row = rowsOf<{ opening: string; net: string }>(result)[0];
        return row ? toCents(row.opening) + toCents(row.net) : 0;
    }

    /**
     * Activar o quitar el efectivo (docs/efectivo.md). Activarlo pide con cuánto efectivo empieza
     * (se puede corregir después); quitarlo solo cuando ya no queda efectivo.
     */
    async setCash(userId: string, dto: { enabled: boolean; openingAmount?: number }) {
        if (!(await this.hasCashColumns())) throw new BadRequestException('El efectivo todavía no está disponible.');
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const profile = await client.query('SELECT cash_enabled, cash_opening_balance FROM personal_profiles WHERE user_id = $1 AND is_active FOR UPDATE', [userId]);
            if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
            if (dto.enabled) {
                const opening = dto.openingAmount ?? Number(rowsOf<{ cash_opening_balance: string }>(profile)[0].cash_opening_balance);
                if (!(opening >= 0)) throw new BadRequestException('El efectivo inicial no puede ser negativo.');
                await client.query(`UPDATE personal_profiles SET cash_enabled = true, cash_opening_balance = $2,
                        cash_opening_on = COALESCE(cash_opening_on, (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date), updated_at = NOW()
                    WHERE user_id = $1`, [userId, roundMoney(opening)]);
            } else {
                const left = await this.cashBalanceCents(client, userId);
                if (left !== 0) throw new BadRequestException(`Todavía tienes $${fromCents(left).toFixed(2)} en efectivo. Deposítalo o anota en qué lo gastaste antes de quitar el efectivo.`);
                await client.query('UPDATE personal_profiles SET cash_enabled = false, updated_at = NOW() WHERE user_id = $1', [userId]);
            }
            await client.query('COMMIT');
            const after = await this.db.query('SELECT cash_enabled, cash_opening_balance FROM personal_profiles WHERE user_id = $1', [userId]);
            return rowsOf<{ cash_enabled: boolean; cash_opening_balance: string }>(after)[0];
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    /**
     * Retirar (banco → efectivo) o depositar (efectivo → banco): dos movimientos con el mismo
     * `transfer_id`, uno sale de una cuenta y el otro entra a la otra. El dinero propio no cambia y
     * no cuentan como ingreso ni gasto. No se deposita más efectivo del que hay.
     */
    async cashTransfer(userId: string, dto: { direction: TransferDirection; amount: number; occurredOn: string; description?: string; requestId?: string }, actor: string) {
        rejectFutureDate(dto.occurredOn, 'La fecha');
        const amount = roundMoney(dto.amount);
        if (!(amount > 0)) throw new BadRequestException('El monto debe ser mayor que cero.');
        const legs = transferLegs(dto.direction);
        const description = dto.description?.trim() || transferDescription(dto.direction);
        const withRequest = Boolean(dto.requestId) && await this.hasTransactionRequestId();
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await this.assertCashEnabled(client, userId, true);
            if (withRequest) {
                const existing = await client.query(`SELECT transfer_id FROM personal_transactions WHERE user_id = $1 AND request_id = $2`, [userId, dto.requestId]);
                if (existing.rowCount) {
                    await client.query('COMMIT');
                    return { transfer_id: rowsOf<{ transfer_id: string }>(existing)[0].transfer_id, duplicate: true };
                }
            }
            if (legs.from === 'cash') {
                const cash = await this.cashBalanceCents(client, userId);
                if (toCents(amount) > cash) throw new BadRequestException(`Solo tienes $${fromCents(Math.max(cash, 0)).toFixed(2)} en efectivo.`);
            }
            const transferId = randomUUID();
            const insert = `INSERT INTO personal_transactions (user_id, kind, amount, occurred_on, description, created_by, account, transfer_id${withRequest ? ', request_id' : ''})
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8${withRequest ? ', $9' : ''}) RETURNING *`;
            const out = await client.query(insert, [userId, 'expense', amount, dto.occurredOn, description, actor, legs.from, transferId, ...(withRequest ? [dto.requestId] : [])]);
            const into = await client.query(`INSERT INTO personal_transactions (user_id, kind, amount, occurred_on, description, created_by, account, transfer_id)
                VALUES ($1, 'income', $2, $3, $4, $5, $6, $7) RETURNING *`, [userId, amount, dto.occurredOn, description, actor, legs.to, transferId]);
            await client.query('COMMIT');
            return { transfer_id: transferId, legs: [out.rows[0], into.rows[0]] };
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    private transactionRequestIdReady = false;

    /** ¿Ya está la columna `request_id`? Solo se recuerda el «sí»: la migración se aplica con el servicio andando. */
    private async hasTransactionRequestId(): Promise<boolean> {
        if (this.transactionRequestIdReady) return true;
        const result = await this.db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'personal_transactions' AND column_name = 'request_id'`);
        this.transactionRequestIdReady = (result.rowCount ?? 0) > 0;
        return this.transactionRequestIdReady;
    }

    async setCategoryBudget(userId: string, dto: SetPersonalCategoryBudgetDto, actor: string) {
        if (!/^\d{4}-\d{2}$/.test(dto.period)) throw new BadRequestException('El período debe tener el formato AAAA-MM');
        const category = await this.db.query(`SELECT 1 FROM personal_categories c
            JOIN personal_profiles p ON p.user_id = c.user_id AND p.is_active
            WHERE c.id = $1 AND c.user_id = $2 AND c.kind = 'expense'`, [dto.categoryId, userId]);
        if (!category.rowCount) throw new BadRequestException('La categoría debe ser un gasto de esta gestión personal');
        const result = await this.db.query(`INSERT INTO personal_category_budgets
            (user_id, category_id, period, amount, created_by, updated_by)
            VALUES ($1,$2,$3,$4,$5,$5)
            ON CONFLICT (user_id, category_id, period) DO UPDATE
            SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by, updated_at = NOW()
            RETURNING id, category_id, period, amount`, [userId, dto.categoryId, dto.period, dto.amount, actor]);
        return result.rows[0];
    }

    async createCategory(userId: string, dto: CreateCategoryDto) {
        const result = await this.db.query(`INSERT INTO personal_categories (user_id, kind, name, color) VALUES ($1,$2,$3,$4) RETURNING *`, [userId, dto.kind, dto.name.trim(), dto.color || '#64748b']);
        return result.rows[0];
    }

    async createRecurrence(userId: string, dto: CreateRecurrenceDto, actor: string) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        if (dto.frequency === 'weekly' && dto.dayOfWeek === undefined) throw new BadRequestException('Selecciona el día de la semana');
        if (dto.frequency !== 'weekly' && dto.dayOfMonth === undefined) throw new BadRequestException('Selecciona el día del mes');
        if (dto.categoryId) {
            const category = await this.db.query('SELECT 1 FROM personal_categories WHERE id = $1 AND user_id = $2 AND kind = $3', [dto.categoryId, userId, dto.kind]);
            if (!category.rowCount) throw new BadRequestException('La categoría no corresponde a este usuario o tipo de movimiento');
        }
        const result = await this.db.query(`WITH recurrence AS (
            INSERT INTO personal_recurrences (user_id, category_id, kind, frequency, amount, description, start_on, day_of_month, day_of_week, end_on, created_by)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            RETURNING *
        ), history AS (
            INSERT INTO personal_recurrence_history (recurrence_id, user_id, event_type, actor, details)
            SELECT id, user_id, 'created', created_by,
                jsonb_build_object('description', description, 'kind', kind, 'frequency', frequency, 'amount', amount, 'start_on', start_on, 'day_of_month', day_of_month, 'day_of_week', day_of_week)
            FROM recurrence
        ) SELECT * FROM recurrence`, [userId, dto.categoryId || null, dto.kind, dto.frequency, dto.amount, dto.description.trim(), dto.startOn, dto.frequency === 'weekly' ? null : dto.dayOfMonth, dto.frequency === 'weekly' ? dto.dayOfWeek : null, dto.endOn || null, actor]);
        return result.rows[0];
    }

    async deactivateRecurrence(userId: string, recurrenceId: string, actor: string) {
        const result = await this.db.query(`WITH recurrence AS (
            UPDATE personal_recurrences
            SET is_active = false, updated_at = NOW()
            WHERE id = $1 AND user_id = $2 AND is_active
            RETURNING *
        ), history AS (
            INSERT INTO personal_recurrence_history (recurrence_id, user_id, event_type, actor, details)
            SELECT id, user_id, 'deactivated', $3,
                jsonb_build_object('description', description, 'kind', kind, 'frequency', frequency, 'amount', amount, 'start_on', start_on, 'day_of_month', day_of_month, 'day_of_week', day_of_week)
            FROM recurrence
        ) SELECT id FROM recurrence`, [recurrenceId, userId, actor]);
        if (!result.rowCount) throw new NotFoundException('Planificación recurrente no encontrada');
        return { success: true };
    }

    async createObligation(userId: string, dto: CreateObligationDto, actor: string) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        if (dto.kind !== 'expense') throw new BadRequestException('Un pendiente representa un valor por pagar');
        if (dto.frequency === 'weekly' && dto.dayOfWeek === undefined) throw new BadRequestException('Selecciona el día de la semana');
        if (['monthly', 'yearly'].includes(dto.frequency) && dto.dayOfMonth === undefined) throw new BadRequestException('Selecciona el día del mes');
        if (dto.categoryId) {
            const category = await this.db.query('SELECT 1 FROM personal_categories WHERE id = $1 AND user_id = $2 AND kind = $3', [dto.categoryId, userId, dto.kind]);
            if (!category.rowCount) throw new BadRequestException('La categoría no corresponde a este usuario o tipo de movimiento');
        }
        const result = await this.db.query(`INSERT INTO personal_obligations (user_id, category_id, kind, frequency, amount, description, due_on, day_of_month, day_of_week, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [userId, dto.categoryId || null, dto.kind, dto.frequency, dto.amount, dto.description.trim(), dto.dueOn, ['monthly', 'yearly'].includes(dto.frequency) ? dto.dayOfMonth : null, dto.frequency === 'weekly' ? dto.dayOfWeek : null, actor]);
        return result.rows[0];
    }

    async confirmObligation(userId: string, obligationId: string, expectedDueOn: string, actor: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const row = await client.query('SELECT * FROM personal_obligations WHERE id = $1 AND user_id = $2 AND is_active FOR UPDATE', [obligationId, userId]);
            if (!row.rowCount) throw new NotFoundException('Pendiente no encontrado');
            const o = row.rows[0];
            const currentDueOn = o.due_on instanceof Date ? o.due_on.toISOString().slice(0, 10) : String(o.due_on).slice(0, 10);
            if (currentDueOn !== expectedDueOn.slice(0, 10)) {
                throw new BadRequestException('Este vencimiento ya fue confirmado o cambió. Actualiza la página.');
            }
            const tx = await client.query(`INSERT INTO personal_transactions (user_id, category_id, kind, amount, occurred_on, description, notes, created_by) VALUES ($1,$2,$3,$4,(CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date,$5,$6,$7) RETURNING id`, [userId, o.category_id, o.kind, o.amount, o.description, `Pago confirmado (${currentDueOn})`, actor]);
            await client.query(`INSERT INTO personal_obligation_payments (obligation_id, transaction_id, due_on, amount) VALUES ($1,$2,$3,$4)`, [o.id, tx.rows[0].id, o.due_on, o.amount]);
            if (o.frequency === 'one_time') await client.query('UPDATE personal_obligations SET is_active = false, updated_at = NOW() WHERE id = $1', [o.id]);
            else await client.query('UPDATE personal_obligations SET due_on = $2::date, remind_after = NULL, updated_at = NOW() WHERE id = $1', [o.id, nextPersonalObligationDueDate(o.due_on, o.frequency, o.day_of_month)]);
            await client.query('COMMIT');
            return { success: true };
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    async postponeObligation(userId: string, obligationId: string, days: number) {
        const result = await this.db.query(`UPDATE personal_obligations SET remind_after = NOW() + ($3::int * INTERVAL '1 day'), updated_at = NOW() WHERE id = $1 AND user_id = $2 AND is_active RETURNING id, remind_after`, [obligationId, userId, days]);
        if (!result.rowCount) throw new NotFoundException('Pendiente no encontrado');
        return result.rows[0];
    }

    async deactivateObligation(userId: string, obligationId: string, expectedDueOn: string) {
        const result = await this.db.query(`UPDATE personal_obligations
            SET is_active = false, remind_after = NULL, updated_at = NOW()
            WHERE id = $1 AND user_id = $2 AND is_active AND due_on = $3::date
            RETURNING id`, [obligationId, userId, expectedDueOn.slice(0, 10)]);
        if (!result.rowCount) throw new BadRequestException('Este pendiente ya cambió o fue eliminado. Actualiza la página.');
        return { success: true };
    }

    async createPersonalLoan(userId: string, dto: CreatePersonalLoanDto, actor: string) {
        rejectFutureDate(dto.lentOn, 'La fecha del préstamo');
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const profile = await client.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
            if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
            const label = `Préstamo a ${dto.borrowerName.trim()}${dto.description?.trim() ? `: ${dto.description.trim()}` : ''}`;
            const transaction = await client.query(`INSERT INTO personal_transactions (user_id, kind, amount, occurred_on, description, notes, created_by) VALUES ($1,'expense',$2,$3,$4,'Capital prestado personalmente',$5) RETURNING id`, [userId, dto.amount, dto.lentOn, label, actor]);
            const loan = await client.query(`INSERT INTO personal_loans (user_id, borrower_name, description, original_amount, outstanding_amount, lent_on, reminder_on, loan_transaction_id, created_by) VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8) RETURNING *`, [userId, dto.borrowerName.trim(), dto.description?.trim() || null, dto.amount, dto.lentOn, dto.reminderOn || null, transaction.rows[0].id, actor]);
            await client.query('COMMIT'); return loan.rows[0];
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    async createPersonalLoanPayment(userId: string, loanId: string, dto: CreatePersonalLoanPaymentDto, actor: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const found = await client.query('SELECT * FROM personal_loans WHERE id = $1 AND user_id = $2 FOR UPDATE', [loanId, userId]);
            if (!found.rowCount) throw new NotFoundException('Préstamo pendiente no encontrado');
            const loan = found.rows[0];
            if (dto.requestId) {
                const existing = await client.query('SELECT id FROM personal_loan_payments WHERE loan_id = $1 AND request_id = $2', [loanId, dto.requestId]);
                if (existing.rowCount) {
                    await client.query('COMMIT');
                    return { success: true, outstanding_amount: Number(loan.outstanding_amount), status: loan.status, duplicate: true };
                }
            }
            if (loan.status !== 'active') throw new BadRequestException('Este préstamo ya fue pagado');
            rejectFutureDate(dto.paidOn, 'La fecha del abono');
            const lentOn = loan.lent_on instanceof Date ? loan.lent_on.toISOString().slice(0, 10) : String(loan.lent_on).slice(0, 10);
            if (dto.paidOn.slice(0, 10) < lentOn) throw new BadRequestException('La fecha del abono no puede ser anterior al préstamo');
            const amount = Math.round(Number(dto.amount) * 100) / 100;
            const outstanding = Math.round(Number(loan.outstanding_amount) * 100) / 100;
            if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Ingresa un abono válido');
            if (amount > outstanding) throw new BadRequestException('El abono supera el saldo pendiente');
            const transaction = await client.query(`INSERT INTO personal_transactions (user_id, kind, amount, occurred_on, description, notes, created_by) VALUES ($1,'income',$2,$3,$4,$5,$6) RETURNING id`, [userId, amount, dto.paidOn, `Abono de ${loan.borrower_name}`, dto.notes?.trim() || null, actor]);
            await client.query(`INSERT INTO personal_loan_payments (loan_id, transaction_id, amount, paid_on, notes, created_by, request_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [loanId, transaction.rows[0].id, amount, dto.paidOn, dto.notes?.trim() || null, actor, dto.requestId || null]);
            const remaining = Math.round((outstanding - amount) * 100) / 100;
            // El cast explícito evita que PostgreSQL intente inferir $2 a la vez como
            // numeric (outstanding_amount) e integer (comparación con 0), que hacía
            // fallar todos los abonos y revertía la transacción completa.
            const updated = await client.query(`UPDATE personal_loans SET outstanding_amount = $2::numeric, status = CASE WHEN $2::numeric = 0::numeric THEN 'paid' ELSE 'active' END, updated_at = NOW() WHERE id = $1 RETURNING outstanding_amount, status`, [loanId, remaining]);
            await client.query('COMMIT');
            return { success: true, outstanding_amount: Number(updated.rows[0].outstanding_amount), status: updated.rows[0].status };
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    async postponePersonalLoan(userId: string, loanId: string, days: number) {
        const result = await this.db.query(`UPDATE personal_loans SET reminder_on = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Guayaquil')::date + $3::int, updated_at = NOW() WHERE id = $1 AND user_id = $2 AND status = 'active' RETURNING id, reminder_on`, [loanId, userId, days]);
        if (!result.rowCount) throw new NotFoundException('Préstamo pendiente no encontrado');
        return result.rows[0];
    }

    async listGroups(userId: string) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        const result = await this.db.query(`SELECT g.id, g.name, (l.user_id = $1) AS linked
            FROM savings_groups g
            JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = $1 AND gm.is_group_admin = true
            LEFT JOIN personal_group_links l ON l.group_id = g.id
            WHERE l.user_id IS NULL OR l.user_id = $1
            ORDER BY g.name`, [userId]);
        return result.rows;
    }

    async linkGroup(userId: string, dto: LinkGroupDto) {
        const result = await this.db.query(`INSERT INTO personal_group_links (user_id, group_id)
            SELECT $1, gm.group_id FROM group_members gm
            JOIN personal_profiles p ON p.user_id = $1 AND p.is_active
            WHERE gm.group_id = $2 AND gm.user_id = $1 AND gm.is_group_admin = true
              AND NOT EXISTS (SELECT 1 FROM personal_group_links existing WHERE existing.group_id = $2)
            ON CONFLICT DO NOTHING RETURNING user_id, group_id`, [userId, dto.groupId]);
        if (!result.rowCount) throw new BadRequestException('Solo el administrador del grupo puede vincularlo y el capital no puede asignarse a dos personas');
        return { success: true };
    }

    async unlinkGroup(userId: string, groupId: string) {
        const result = await this.db.query('DELETE FROM personal_group_links WHERE user_id = $1 AND group_id = $2 RETURNING group_id', [userId, groupId]);
        if (!result.rowCount) throw new NotFoundException('Vinculación no encontrada');
        return { success: true };
    }

    async removeProfile(userId: string) {
        const result = await this.db.query('UPDATE personal_profiles SET is_active = false, updated_at = NOW() WHERE user_id = $1 AND is_active RETURNING user_id', [userId]);
        if (!result.rowCount) throw new NotFoundException('Gestión personal no encontrada');
        return { success: true };
    }
}
