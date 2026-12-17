// El interés solo lo paga el banco: el efectivo no entra en la base (docs/efectivo.md).
import { bankOnlySql } from './personal-cash';
import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { ChargesReportsService } from '../charges/charges-reports.service';
import { ecuadorYMD } from '../notifications/fine-utils';
import { UpdateInterestSettingsDto } from './dto/personal.dto';
import {
    addDays, businessDaysBetween, CLOSE_LABEL, DEFAULT_ANNUAL_RATE, DEFAULT_DAY_BASIS, DEFAULT_EFFECTIVE_RATE, deliveryInstant,
    effectiveFromNominal, formatRate, fromCents, lastClosedDay, nominalFromEffective, projectInterest, quoteInterest, toCents,
} from './personal-interest';

/** Lo mínimo que necesitamos de `DatabaseService` o de un `PoolClient`. */
type QueryRunner = { query: (text: string, params?: any[]) => Promise<any> };

const INTEREST_CATEGORY = { name: 'Intereses', color: '#0d9488' };
const SYSTEM_ACTOR = 'sistema:interes';
/** Pasada esta demora respecto a la entrega prevista (00:30), el día se marca como estimado. */
const LATE_AFTER_MS = 60 * 60 * 1000;

function ecuadorDateKey(now = new Date()): string {
    const ec = ecuadorYMD(now);
    return `${ec.y}-${String(ec.m + 1).padStart(2, '0')}-${String(ec.day).padStart(2, '0')}`;
}

function ecuadorHourMinute(now = new Date()): number {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value);
    return hour * 60 + minute;
}

export interface InterestSettings {
    enabled: boolean;
    /** Efectiva anual: la que publica el tarifario del banco y la que se edita. */
    effectiveRate: number;
    /** Nominal anual derivada (fórmula mensual del BCE): la que entra en el cálculo diario. */
    annualRate: number;
    dayBasis: number;
    includeGroupCapital: boolean;
    startOn: string | null;
    accountLabel: string;
    categoryId: string | null;
}

const DEFAULT_SETTINGS: InterestSettings = {
    enabled: false,
    effectiveRate: DEFAULT_EFFECTIVE_RATE,
    annualRate: DEFAULT_ANNUAL_RATE,
    dayBasis: DEFAULT_DAY_BASIS,
    includeGroupCapital: true,
    startOn: null,
    accountLabel: 'Cuenta de interés flexible',
    categoryId: null,
};

@Injectable()
export class PersonalInterestService implements OnApplicationBootstrap {
    private readonly logger = new Logger(PersonalInterestService.name);

    constructor(private readonly db: DatabaseService, private readonly reports: ChargesReportsService) {}

    // ------------------------------------------------------------------ cron
    /** Recupera días pendientes tras un reinicio sin bloquear el arranque. */
    onApplicationBootstrap(): void {
        void this.accrueAll().catch((error) => this.logger.error('Falló la recuperación inicial del interés', error as Error));
    }

    /**
     * El banco entrega el interés de un día a las 00:30 del día siguiente (el del lunes, el martes a las
     * 00:30; el del viernes, el sábado a las 00:30). SOMA lo registra a esa misma hora, con la fecha del
     * día que cubre.
     */
    @Cron('30 0 * * *', { name: 'personal-interest-delivery', timeZone: 'America/Guayaquil' })
    async deliver(): Promise<void> {
        await this.accrueAll();
    }

    /** Red de seguridad: si la entrega no corrió (servidor apagado), registra los días ya vencidos. */
    @Cron('20 * * * *', { name: 'personal-interest-catch-up', timeZone: 'America/Guayaquil' })
    async catchUp(): Promise<void> {
        await this.accrueAll();
    }

    async accrueAll(): Promise<void> {
        let users;
        try {
            users = await this.db.query('SELECT user_id FROM personal_interest_settings WHERE enabled');
        } catch (error) {
            // Entre desplegar y aplicar la migración la tabla aún no existe: no es un fallo grave.
            this.logger.warn(`Interés omitido: ${(error as Error).message}`);
            return;
        }
        for (const row of users.rows) {
            try {
                const result = await this.accrueForUser(row.user_id);
                if (result.created > 0) this.logger.log(`Interés devengado para ${row.user_id}: ${result.days.join(', ')}`);
            } catch (error) {
                // Un usuario con un problema no debe impedir el interés de los demás.
                this.logger.error(`Falló el interés de ${row.user_id}`, error as Error);
            }
        }
    }

    // -------------------------------------------------------------- lectura
    async getSettings(userId: string): Promise<InterestSettings> {
        const result = await this.db.query(
            `SELECT enabled, annual_rate, effective_rate, day_basis, include_group_capital, start_on::text AS start_on, account_label, category_id
             FROM personal_interest_settings WHERE user_id = $1`, [userId]);
        const row = result.rows[0];
        if (!row) return { ...DEFAULT_SETTINGS };
        return {
            enabled: row.enabled,
            effectiveRate: row.effective_rate === null || row.effective_rate === undefined ? effectiveFromNominal(row.annual_rate) : Number(row.effective_rate),
            annualRate: Number(row.annual_rate),
            dayBasis: Number(row.day_basis),
            includeGroupCapital: row.include_group_capital,
            startOn: row.start_on,
            accountLabel: row.account_label,
            categoryId: row.category_id,
        };
    }

    async holidaySet(): Promise<Set<string>> {
        const result = await this.db.query('SELECT holiday_on::text AS holiday_on FROM bank_holidays');
        return new Set(result.rows.map((row) => row.holiday_on));
    }

    /** Capital físico de los grupos vinculados + sus Fondos de SOMA: lo mismo que suma el "Total bajo gestión". */
    async linkedCapital(userId: string): Promise<number> {
        const ec = ecuadorYMD(new Date());
        const period = `${ec.y}-${String(ec.m + 1).padStart(2, '0')}`;
        const linked = await this.db.query(`SELECT g.id FROM personal_group_links l JOIN savings_groups g ON g.id = l.group_id WHERE l.user_id = $1`, [userId]);
        let total = 0;
        for (const group of linked.rows) {
            const metrics = await this.reports.getMonthlyMetrics(group.id, period);
            // Las multas al Fondo SOMA salen de la caja del grupo pero siguen en la misma cuenta del
            // banco: la base del interés no cambia (docs/multas-al-fondo-soma.md).
            total += Number(metrics.global.physicalCash || 0) + Number(metrics.global.somaFinesAllTime || 0);
        }
        return total;
    }

    private async balanceAsOf(runner: QueryRunner, userId: string, on: string): Promise<number> {
        const result = await runner.query(
            `SELECT p.opening_balance + COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount ELSE -t.amount END), 0) AS balance
             FROM personal_profiles p
             LEFT JOIN personal_transactions t ON t.user_id = p.user_id AND t.voided_at IS NULL AND t.occurred_on <= $2::date AND ${bankOnlySql('t')}
             WHERE p.user_id = $1 GROUP BY p.opening_balance`, [userId, on]);
        return Number(result.rows[0]?.balance || 0);
    }

    async listAccruals(userId: string, limit = 30) {
        const result = await this.db.query(
            `SELECT a.id, a.accrual_on::text AS accrual_on, a.days, a.personal_balance, a.group_capital, a.base_balance,
                    a.annual_rate, a.day_basis, a.computed_amount, a.bank_amount, a.estimated, a.transaction_id,
                    COALESCE(t.amount, 0) AS recorded_amount
             FROM personal_interest_accruals a LEFT JOIN personal_transactions t ON t.id = a.transaction_id AND t.voided_at IS NULL
             WHERE a.user_id = $1 ORDER BY a.accrual_on DESC LIMIT $2`, [userId, Math.max(1, Math.min(limit, 200))]);
        return result.rows.map((row) => ({
            id: row.id,
            accrualOn: row.accrual_on,
            days: Number(row.days),
            personalBalance: Number(row.personal_balance),
            groupCapital: Number(row.group_capital),
            baseBalance: Number(row.base_balance),
            annualRate: Number(row.annual_rate),
            dayBasis: Number(row.day_basis),
            computedAmount: Number(row.computed_amount),
            bankAmount: row.bank_amount === null ? null : Number(row.bank_amount),
            recordedAmount: Number(row.recorded_amount),
            estimated: row.estimated,
        }));
    }

    /** Todo lo que necesita la pantalla de interés en una sola llamada. */
    async getOverview(userId: string, options: { linkedCapital?: number } = {}) {
        const settings = await this.getSettings(userId);
        const holidays = await this.holidaySet();
        const today = ecuadorDateKey();
        const month = today.slice(0, 7);
        const [accruals, totals, upcoming] = await Promise.all([
            this.listAccruals(userId, 14),
            this.db.query(
                `SELECT COALESCE(SUM(t.amount) FILTER (WHERE to_char(a.accrual_on, 'YYYY-MM') = $2), 0) AS month_total,
                        COALESCE(SUM(t.amount) FILTER (WHERE to_char(a.accrual_on, 'YYYY') = $3), 0) AS year_total,
                        COALESCE(SUM(t.amount), 0) AS lifetime_total, COUNT(a.id)::int AS accrual_count
                 FROM personal_interest_accruals a LEFT JOIN personal_transactions t ON t.id = a.transaction_id AND t.voided_at IS NULL
                 WHERE a.user_id = $1`, [userId, month, today.slice(0, 4)]),
            this.db.query(`SELECT holiday_on::text AS holiday_on, name FROM bank_holidays WHERE holiday_on >= $1::date ORDER BY holiday_on LIMIT 8`, [today]),
        ]);

        // Próximo devengo y su estimación con el saldo de hoy. El de un día se entrega a las 00:30 del siguiente.
        let next: { accrualOn: string; days: number; estimatedAmount: number; baseBalance: number; postsAt: string } | null = null;
        if (settings.enabled && settings.startOn) {
            const lastDate = accruals[0]?.accrualOn;
            let candidate = lastDate ? addDays(lastDate, 1) : settings.startOn;
            if (candidate < settings.startOn) candidate = settings.startOn;
            const [nextDay] = businessDaysBetween(candidate, addDays(candidate, 14), holidays);
            if (nextDay) {
                const personal = await this.balanceAsOf(this.db, userId, nextDay > today ? today : nextDay);
                const capital = settings.includeGroupCapital ? (options.linkedCapital ?? await this.linkedCapital(userId)) : 0;
                const quote = quoteInterest(nextDay, personal + capital, settings.annualRate, settings.dayBasis, holidays);
                next = { accrualOn: nextDay, days: quote.days, estimatedAmount: fromCents(quote.amountCents), baseBalance: fromCents(quote.baseCents), postsAt: `${addDays(nextDay, 1)} ${CLOSE_LABEL}` };
            }
        }

        const row = totals.rows[0];
        return {
            settings,
            rateLabel: `${formatRate(settings.effectiveRate)} efectiva → ${formatRate(settings.annualRate)} nominal / ${settings.dayBasis}`,
            summary: {
                monthTotal: Number(row.month_total),
                yearTotal: Number(row.year_total),
                lifetimeTotal: Number(row.lifetime_total),
                accrualCount: Number(row.accrual_count),
                last: accruals[0] ?? null,
                next,
            },
            accruals,
            upcomingHolidays: upcoming.rows.map((h) => ({ date: h.holiday_on, name: h.name })),
        };
    }

    // ------------------------------------------------------------ escritura
    private async ensureCategory(client: QueryRunner, userId: string): Promise<string> {
        const found = await client.query(`SELECT id FROM personal_categories WHERE user_id = $1 AND kind = 'income' AND name = $2`, [userId, INTEREST_CATEGORY.name]);
        if (found.rowCount) return found.rows[0].id;
        const created = await client.query(
            `INSERT INTO personal_categories (user_id, kind, name, color) VALUES ($1, 'income', $2, $3)
             ON CONFLICT (user_id, kind, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [userId, INTEREST_CATEGORY.name, INTEREST_CATEGORY.color]);
        return created.rows[0].id;
    }

    async updateSettings(userId: string, dto: UpdateInterestSettingsDto, actor: string) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        const current = await this.getSettings(userId);
        const today = ecuadorDateKey();
        const enabling = dto.enabled === true && !current.enabled;

        let startOn = current.startOn;
        if (enabling) {
            const requested = dto.startOn?.slice(0, 10) ?? addDays(today, 1);
            if (requested < today) throw new BadRequestException('El interés no puede empezar en una fecha pasada: los días anteriores no se pueden reconstruir con exactitud');
            startOn = requested;
        } else if (dto.startOn && !current.enabled && dto.enabled !== false) {
            startOn = dto.startOn.slice(0, 10);
        }

        // La efectiva (tarifario) manda: la nominal se deriva de ella. Se acepta una nominal directa solo
        // si no se indica la efectiva, y entonces la efectiva se calcula a la inversa.
        let effectiveRate = current.effectiveRate;
        let annualRate = current.annualRate;
        if (dto.effectiveRate !== undefined) {
            effectiveRate = dto.effectiveRate;
            annualRate = nominalFromEffective(dto.effectiveRate);
        } else if (dto.annualRate !== undefined) {
            annualRate = dto.annualRate;
            effectiveRate = effectiveFromNominal(dto.annualRate);
        }

        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const categoryId = await this.ensureCategory(client, userId);
            await client.query(
                `INSERT INTO personal_interest_settings (user_id, enabled, annual_rate, effective_rate, day_basis, include_group_capital, start_on, account_label, category_id)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
                 ON CONFLICT (user_id) DO UPDATE SET enabled = EXCLUDED.enabled, annual_rate = EXCLUDED.annual_rate, effective_rate = EXCLUDED.effective_rate,
                   day_basis = EXCLUDED.day_basis, include_group_capital = EXCLUDED.include_group_capital, start_on = EXCLUDED.start_on,
                   account_label = EXCLUDED.account_label, category_id = EXCLUDED.category_id, updated_at = NOW()`,
                [userId, dto.enabled ?? current.enabled, annualRate, effectiveRate, dto.dayBasis ?? current.dayBasis,
                    dto.includeGroupCapital ?? current.includeGroupCapital, startOn, dto.accountLabel?.trim() || current.accountLabel, categoryId]);
            await client.query('COMMIT');
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
        this.logger.log(`Interés de ${userId} ${dto.enabled === false ? 'desactivado' : 'configurado'} por ${actor}`);
        return this.getSettings(userId);
    }

    /**
     * Devenga los días hábiles pendientes de un usuario. Es IDEMPOTENTE: un candado por usuario y
     * la restricción UNIQUE (user_id, accrual_on) impiden duplicar un día aunque corran a la vez
     * el cierre, la recuperación horaria y un reinicio.
     */
    async accrueForUser(userId: string): Promise<{ created: number; days: string[] }> {
        const settings = await this.getSettings(userId);
        if (!settings.enabled || !settings.startOn) return { created: 0, days: [] };

        // Solo se devengan días ya entregados: el de ayer, desde las 00:30 de hoy.
        const today = ecuadorDateKey();
        const upTo = lastClosedDay(today, ecuadorHourMinute());
        const lastRow = await this.db.query('SELECT max(accrual_on)::text AS last FROM personal_interest_accruals WHERE user_id = $1', [userId]);
        const last: string | null = lastRow.rows[0]?.last ?? null;
        let from = last ? addDays(last, 1) : settings.startOn;
        if (from < settings.startOn) from = settings.startOn;
        if (from > upTo) return { created: 0, days: [] };

        const holidays = await this.holidaySet();
        const pending = businessDaysBetween(from, upTo, holidays);
        if (!pending.length) return { created: 0, days: [] };

        // El capital de los grupos solo se conoce "en vivo": si la entrega se retrasó más de una hora
        // (recuperación tras una caída), es una estimación y así se marca en el registro.
        const groupCapital = settings.includeGroupCapital ? await this.linkedCapital(userId) : 0;
        const created: string[] = [];
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`personal-interest:${userId}`]);
            const categoryId = settings.categoryId ?? await this.ensureCategory(client, userId);
            for (const day of pending) {
                const exists = await client.query('SELECT 1 FROM personal_interest_accruals WHERE user_id = $1 AND accrual_on = $2::date', [userId, day]);
                if (exists.rowCount) continue;
                const personal = await this.balanceAsOf(client, userId, day);
                const base = personal + groupCapital;
                const quote = quoteInterest(day, base, settings.annualRate, settings.dayBasis, holidays);
                const amount = fromCents(quote.amountCents);

                let transactionId: string | null = null;
                if (quote.amountCents > 0) {
                    const note = `Saldo base ${formatMoney(base)} · ${formatRate(settings.annualRate)} / ${settings.dayBasis} · ${quote.days} ${quote.days === 1 ? 'día' : 'días'}`;
                    const tx = await client.query(
                        `INSERT INTO personal_transactions (user_id, category_id, kind, amount, occurred_on, description, notes, created_by)
                         VALUES ($1, $2, 'income', $3, $4::date, $5, $6, $7) RETURNING id`,
                        [userId, categoryId, amount, day, `Interés ${settings.accountLabel.toLowerCase()}`, note, SYSTEM_ACTOR]);
                    transactionId = tx.rows[0].id;
                }
                await client.query(
                    `INSERT INTO personal_interest_accruals
                       (user_id, accrual_on, days, personal_balance, group_capital, base_balance, annual_rate, day_basis, computed_amount, estimated, transaction_id)
                     VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
                    [userId, day, quote.days, personal, groupCapital, base, settings.annualRate, settings.dayBasis, amount, Date.now() - deliveryInstant(day).getTime() > LATE_AFTER_MS, transactionId]);
                created.push(day);
            }
            await client.query('COMMIT');
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
        return { created: created.length, days: created };
    }

    /** Ejecutar ahora: solo registra días ya entregados (el de ayer desde las 00:30), nunca el de hoy. */
    async runNow(userId: string) {
        return this.accrueForUser(userId);
    }

    /**
     * Modelo predictivo: cuánto interés generará el saldo ACTUAL en los próximos meses, con la misma
     * regla que el cálculo real. Funciona aunque el interés aún no esté activado, para ver qué rendiría.
     * El saldo solo cambia por el interés y por un aporte mensual opcional.
     */
    async getProjection(userId: string, months = 12, monthlyDeposit = 0) {
        const profile = await this.db.query('SELECT 1 FROM personal_profiles WHERE user_id = $1 AND is_active', [userId]);
        if (!profile.rowCount) throw new NotFoundException('La gestión personal no está habilitada para este usuario');
        const settings = await this.getSettings(userId);
        const holidays = await this.holidaySet();
        const today = ecuadorDateKey();
        const personal = await this.balanceAsOf(this.db, userId, today);
        const capital = settings.includeGroupCapital ? await this.linkedCapital(userId) : 0;
        const base = personal + capital;

        // El primer día que falta por devengar: mañana, o la fecha de inicio si aún no empezó.
        const startFloor = settings.enabled && settings.startOn && settings.startOn > addDays(today, 1) ? settings.startOn : addDays(today, 1);
        const horizon = Math.max(1, Math.min(36, Math.floor(months)));
        const deposit = Math.max(0, monthlyDeposit);
        const projection = projectInterest({
            startBalanceCents: toCents(base), annualRate: settings.annualRate, dayBasis: settings.dayBasis,
            fromDate: startFloor, months: horizon, holidays, monthlyDepositCents: toCents(deposit),
        });
        const knownUntil = [...holidays].sort().at(-1) ?? null;
        const horizonEnd = addDays(startFloor, horizon * 31);
        return {
            baseBalance: fromCents(toCents(base)),
            personalBalance: personal,
            groupCapital: capital,
            effectiveRate: settings.effectiveRate,
            annualRate: settings.annualRate,
            dayBasis: settings.dayBasis,
            monthlyDeposit: deposit,
            fromDate: startFloor,
            months: projection.months.map((m) => ({
                month: m.month, interest: fromCents(m.interestCents), endBalance: fromCents(m.endBalanceCents), businessDays: m.businessDays, partial: m.partial,
            })),
            totalInterest: fromCents(projection.totalInterestCents),
            endBalance: fromCents(projection.endBalanceCents),
            // Los feriados no cargados no se descuentan: si el horizonte los supera, la cifra es aproximada.
            holidaysKnownUntil: knownUntil,
            approximate: knownUntil === null || horizonEnd > knownUntil,
        };
    }

    /** Conciliación: el banco acreditó otro monto que el calculado; el movimiento se ajusta a lo real. */
    async reconcileAccrual(userId: string, accrualId: string, bankAmount: number, actor: string) {
        const amount = fromCents(toCents(bankAmount));
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const found = await client.query(
                `SELECT id, accrual_on::text AS accrual_on, transaction_id FROM personal_interest_accruals WHERE id = $1 AND user_id = $2 FOR UPDATE`, [accrualId, userId]);
            if (!found.rowCount) throw new NotFoundException('Interés no encontrado');
            const accrual = found.rows[0];
            if (accrual.transaction_id) {
                await client.query(
                    `UPDATE personal_transactions SET amount = $2, notes = COALESCE(notes, '') || ' · Ajustado al monto acreditado por el banco', updated_at = NOW()
                     WHERE id = $1 AND user_id = $3`, [accrual.transaction_id, amount, userId]);
            } else {
                const categoryId = await this.ensureCategory(client, userId);
                const tx = await client.query(
                    `INSERT INTO personal_transactions (user_id, category_id, kind, amount, occurred_on, description, notes, created_by)
                     VALUES ($1, $2, 'income', $3, $4::date, 'Interés cuenta de interés flexible', 'Monto acreditado por el banco', $5) RETURNING id`,
                    [userId, categoryId, amount, accrual.accrual_on, actor]);
                await client.query('UPDATE personal_interest_accruals SET transaction_id = $2 WHERE id = $1', [accrualId, tx.rows[0].id]);
            }
            await client.query('UPDATE personal_interest_accruals SET bank_amount = $2 WHERE id = $1', [accrualId, amount]);
            await client.query('COMMIT');
            return { success: true, bankAmount: amount };
        } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    }

    // ------------------------------------------------------------- feriados
    async listHolidays() {
        const result = await this.db.query(`SELECT holiday_on::text AS holiday_on, name FROM bank_holidays WHERE holiday_on >= (CURRENT_DATE - INTERVAL '30 days') ORDER BY holiday_on`);
        return result.rows.map((row) => ({ date: row.holiday_on, name: row.name }));
    }

    async addHoliday(date: string, name: string) {
        await this.db.query(`INSERT INTO bank_holidays (holiday_on, name) VALUES ($1::date, $2) ON CONFLICT (holiday_on) DO UPDATE SET name = EXCLUDED.name`, [date.slice(0, 10), name.trim()]);
        return { success: true };
    }

    async removeHoliday(date: string) {
        const result = await this.db.query('DELETE FROM bank_holidays WHERE holiday_on = $1::date RETURNING holiday_on', [date.slice(0, 10)]);
        if (!result.rowCount) throw new NotFoundException('Feriado no encontrado');
        return { success: true };
    }
}

/** Mismo formato que ve el usuario en la aplicación: $4.761,07. */
function formatMoney(value: number): string {
    return new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(value);
}
