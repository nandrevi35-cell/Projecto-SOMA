import { roundMoney } from '../common/money';
import { capitalCashFlows } from '../capital/group-cash';
import { adminFeePayoutsOut, adminFeePayoutsReady } from '../capital/admin-fee-advances';
import { somaFinesOut } from '../capital/soma-fines';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { calculateInterestDistribution, InterestAttribution, InterestParticipant } from './interest-distribution-calculator';
import { CapitalBooksService } from '../capital/capital-books.service';
import { usesCapitalBooks } from '../capital/capital-funding';
import { CapitalCloseout, computeCapitalCloseout } from '../capital/closeout-capital';
import { annualPolicy, type AnnualPolicy } from '../groups/annual-policy';
import { fullNameSql } from '../common/member-name';

// Reportes / métricas de SOLO LECTURA del panel admin (recaudado mensual y global,
// liquidez, distribución de interés, historial de comprobantes). Extraído de
// ChargesService para adelgazar ese archivo -- el SQL es idéntico, sin cambio de
// comportamiento (verificado con un diff de la salida real de los 5 endpoints).
const roundCents = roundMoney;
const VOUCHER_HISTORY_GLOBAL_LIMIT = 300;

@Injectable()
export class ChargesReportsService {
    constructor(private db: DatabaseService, @Optional() private capital?: CapitalBooksService) { }

    /**
     * Grupos 2027+: el interés de cada socio sale de lo que ganaron sus bolsas (préstamos y
     * actividades), ya sin su aporte al fondo de premios (docs/ahorro-extra.md §2.6). La
     * cobertura de pérdidas no cambia el interés, solo el capital (la aplica el cierre).
     */
    async capitalCloseout(groupId: string, memberIds: string[], rewardPercent: number, coverage: Record<string, number> = {}): Promise<CapitalCloseout> {
        if (!this.capital) throw new BadRequestException('Las bolsas de capital no están disponibles');
        const books = await this.capital.loadBooks(this.db, groupId);
        return computeCapitalCloseout(books, memberIds, rewardPercent, coverage);
    }

    async assertGroupCycle(groupId: string, year: number) {
        const result = await this.db.query('SELECT cycle_year, annual_rules, capital_books FROM savings_groups WHERE id = $1', [groupId]);
        if (!result.rows.length || Number(result.rows[0].cycle_year) !== year) {
            throw new BadRequestException('El año solicitado no pertenece al ciclo del grupo');
        }
        return result.rows[0];
    }

    async getInterestSimulationAdjustments(groupId: string, year?: number) {
        if (year !== undefined) await this.assertGroupCycle(groupId, year);
        const params: (string | Date)[] = [groupId];
        let dateFilter = '';
        if (year) {
            params.push(new Date(year, 0, 1), new Date(year, 11, 31, 23, 59, 59, 999));
            dateFilter = 'AND effective_date >= $2 AND effective_date <= $3';
        }
        const result = await this.db.query(
            `SELECT id, target, amount, description, effective_date, created_by, created_at
             FROM interest_simulation_adjustments
             WHERE group_id = $1 ${dateFilter}
             ORDER BY effective_date DESC, created_at DESC`,
            params,
        );
        return result.rows;
    }

    async createInterestSimulationAdjustment(groupId: string, data: { target: 'collected' | 'planned'; amount: number; description: string; effectiveDate: string }, createdBy: string) {
        if (!Number.isFinite(data.amount) || data.amount === 0) {
            throw new BadRequestException('El ajuste debe ser distinto de cero');
        }
        if (!data.description.trim()) {
            throw new BadRequestException('Describe el motivo del ajuste');
        }
        const year = Number(data.effectiveDate.slice(0, 4));
        await this.assertGroupCycle(groupId, year);
        const result = await this.db.query(
            `INSERT INTO interest_simulation_adjustments (group_id, target, amount, description, effective_date, created_by)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, target, amount, description, effective_date, created_by, created_at`,
            [groupId, data.target, roundCents(data.amount), data.description.trim(), data.effectiveDate, createdBy],
        );
        return result.rows[0];
    }

    async deleteInterestSimulationAdjustment(groupId: string, id: string) {
        const result = await this.db.query(
            'DELETE FROM interest_simulation_adjustments WHERE id = $1 AND group_id = $2 RETURNING id',
            [id, groupId],
        );
        if (!result.rows.length) throw new BadRequestException('Ajuste no encontrado');
        return { success: true };
    }

    async getVouchersByGroup(groupId: string, period?: string) {
        const hasPeriod = !!period;

        // Optimized query:
        // 1. Direct filter by v.group_id (indexed)
        // 2. Fetch charge details in a single aggregation subquery
        const query = `
            SELECT
                v.id, v.amount, v.notes, v.date, v.transaction_id,
                v.origin_name, v.origin_account, v.destination_name,
                v.destination_account, v.bank_name, v.group_id, v.created_at,
                (v.url IS NOT NULL AND v.url != '') as has_url,
                (
                    SELECT json_agg(
                        json_build_object(
                            'id', va.id,
                            'amount', va.amount,
                            'fine_amount', COALESCE(va.fine_amount, 0),
                            'charge_id', c.id,
                            'charge_type', c.type,
                            'period', c.period,
                            'member_name', ${fullNameSql('u')}
                        )
                    )
                    FROM voucher_allocations va
                    JOIN charges c ON va.charge_id = c.id
                    JOIN users u ON c.user_id = u.id
                    WHERE va.voucher_id = v.id
                ) as allocations,
                (SELECT COUNT(*) FROM voucher_allocations va WHERE va.voucher_id = v.id) as charge_count
            FROM vouchers v
            WHERE v.group_id = $1
            ${hasPeriod ? `AND to_char(v.date, 'YYYY-MM') = $2` : ''}
            ORDER BY v.date DESC, v.created_at DESC
            ${hasPeriod ? '' : `LIMIT ${VOUCHER_HISTORY_GLOBAL_LIMIT}`}
        `;

        const params: any[] = [groupId];
        if (hasPeriod) params.push(period);

        const result = await this.db.query(query, params);
        return result.rows;
    }

    async getMonthlyCollections(groupId: string, month: string) {
        const [year, m] = month.split('-').map(Number);
        const startDate = new Date(year, m - 1, 1);
        const endDate = new Date(year, m, 0, 23, 59, 59, 999);

        // Recaudación de caja: solo comprobantes fechados en este mes.
        // Las compensaciones internas no vuelven a ingresar dinero.
        const query = `
            WITH loan_splits AS (
                SELECT
                    va.id as va_id,
                    va.amount as va_amount,
                    va.fine_amount,
                    c.type,
                    c.amount as charge_amount,
                    l.amount as loan_amount,
                    l.interest_rate,
                    l.term_months,
                    CASE WHEN l.id IS NOT NULL AND l.term_months > 0 THEN
                        (l.amount::numeric / l.term_months)
                    ELSE 0 END as capital_per_month,
                    CASE WHEN l.id IS NOT NULL THEN
                        (l.amount::numeric * l.interest_rate / 100)
                    ELSE 0 END as interest_per_month
                FROM voucher_allocations va
                JOIN vouchers v ON va.voucher_id = v.id
                JOIN charges c ON va.charge_id = c.id
                LEFT JOIN loans l ON c.type = 'loan_payment'
                    AND l.user_id = c.user_id
                    AND l.status IN ('active', 'approved', 'completed', 'paid')
                    AND c.notes LIKE '%' || l.id::text || '%'
                WHERE c.group_id = $1
                  AND v.date >= $2
                  AND v.date <= $3
            )
            SELECT
                CASE
                    WHEN type = 'loan_payment' THEN 'loan_capital'
                    ELSE type
                END as type,
                COALESCE(SUM(
                    CASE WHEN type = 'loan_payment' AND (capital_per_month + interest_per_month) > 0 THEN
                        (va_amount - COALESCE(fine_amount, 0)) * capital_per_month / (capital_per_month + interest_per_month)
                    ELSE va_amount - COALESCE(fine_amount, 0) END
                ), 0) as total_paid,
                COALESCE(SUM(fine_amount), 0) as total_fines,
                COUNT(*) as payment_count
            FROM loan_splits
            GROUP BY CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END

            UNION ALL

            SELECT
                'loan_interest' as type,
                COALESCE(SUM(
                    CASE WHEN (capital_per_month + interest_per_month) > 0 THEN
                        (va_amount - COALESCE(fine_amount, 0)) * interest_per_month / (capital_per_month + interest_per_month)
                    ELSE 0 END
                ), 0) as total_paid,
                0 as total_fines,
                COUNT(*) as payment_count
            FROM loan_splits
            WHERE type = 'loan_payment'
        `;

        const result = await this.db.query(query, [groupId, startDate, endDate]);
        const combined = new Map<string, { type: string; total_paid: number; total_fines: number; payment_count: number }>();
        for (const row of result.rows) {
            const prev = combined.get(row.type) || { type: row.type, total_paid: 0, total_fines: 0, payment_count: 0 };
            prev.total_paid += Number(row.total_paid);
            prev.total_fines += Number(row.total_fines);
            prev.payment_count += Number(row.payment_count);
            combined.set(row.type, prev);
        }
        return Array.from(combined.values()).filter(r => r.total_paid !== 0 || r.total_fines !== 0);
    }

    // Fórmula única de capital/interés (capital_per_month = amount/term_months,
    // interest_per_month = amount*rate/100): se repite en varias queries de este
    // archivo (getGlobalCollections, getMonthlyMetrics, getInterestDistribution)
    // porque SQL no puede llamar a una función JS compartida -- la fuente de verdad
    // en código es `computeLoanSplit` (backend/src/charges/loan-math.ts); cualquier
    // cambio a esta fórmula debe replicarse ahí y en todas las CTEs `capital_per_month`/
    // `interest_per_month` de este archivo.
    async getGlobalCollections(groupId: string) {
        // combined: puede tener DOS filas con el mismo type='loan_interest' -- una desde
        // loan_payment históricos (splitteados proporcionalmente, segundo SELECT) y otra
        // desde cargos loan_interest nuevos (ya su propio tipo, primer SELECT vía el
        // "ELSE type" pass-through). El SELECT final agrupa por type para sumarlas en una
        // sola fila -- si no, un consumidor que hace .find(r => r.type==='loan_interest')
        // se queda solo con la primera y descarta plata real.
        const query = `
            WITH loan_splits AS (
                SELECT
                    va.id as va_id,
                    va.amount as va_amount,
                    va.fine_amount,
                    c.type,
                    c.amount as charge_amount,
                    l.amount as loan_amount,
                    l.interest_rate,
                    l.term_months,
                    CASE WHEN l.id IS NOT NULL AND l.term_months > 0 THEN
                        (l.amount::numeric / l.term_months)
                    ELSE 0 END as capital_per_month,
                    CASE WHEN l.id IS NOT NULL THEN
                        (l.amount::numeric * l.interest_rate / 100)
                    ELSE 0 END as interest_per_month
                FROM voucher_allocations va
                JOIN vouchers v ON va.voucher_id = v.id
                JOIN charges c ON va.charge_id = c.id
                LEFT JOIN loans l ON c.type IN ('loan_payment', 'loan_capital', 'loan_interest')
                    AND l.user_id = c.user_id
                    AND l.status IN ('active', 'approved', 'completed', 'paid')
                    AND c.notes LIKE '%' || l.id::text || '%'
                WHERE c.group_id = $1
            ),
            combined AS (
                SELECT
                    CASE
                        WHEN type = 'loan_payment' THEN 'loan_capital'
                        ELSE type
                    END as type,
                    COALESCE(SUM(
                        CASE WHEN type = 'loan_payment' AND (capital_per_month + interest_per_month) > 0 THEN
                            (va_amount - COALESCE(fine_amount, 0)) * capital_per_month / (capital_per_month + interest_per_month)
                        ELSE va_amount - COALESCE(fine_amount, 0) END
                    ), 0) as total_paid,
                    COALESCE(SUM(fine_amount), 0) as total_fines,
                    COUNT(*) as payment_count
                FROM loan_splits
                GROUP BY CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END

                UNION ALL

                SELECT
                    'loan_interest' as type,
                    COALESCE(SUM(
                        CASE WHEN (capital_per_month + interest_per_month) > 0 THEN
                            (va_amount - COALESCE(fine_amount, 0)) * interest_per_month / (capital_per_month + interest_per_month)
                        ELSE 0 END
                    ), 0) as total_paid,
                    0 as total_fines,
                    COUNT(*) as payment_count
                FROM loan_splits
                WHERE type = 'loan_payment'
            )
            SELECT type, SUM(total_paid) as total_paid, SUM(total_fines) as total_fines, SUM(payment_count) as payment_count
            FROM combined
            GROUP BY type
        `;

        const result = await this.db.query(query, [groupId]);
        return result.rows.filter(r => Number(r.total_paid) !== 0 || Number(r.total_fines) !== 0);
    }

    async getMonthlyMetrics(groupId: string, month: string) {
        const [year, m] = month.split('-').map(Number);
        const startDate = new Date(year, m - 1, 1);
        const endDate = new Date(year, m, 0, 23, 59, 59, 999);

        // Cada meta pertenece a los cargos de ESTE período. Un pago anterior aplicado
        // al cargo reduce la meta; pagos del mes no cambian el plan. La deuda de períodos
        // anteriores se devuelve aparte, sin disfrazarla de meta nueva.
        const monthlyExpectedQuery = `
            WITH loan_data AS (
                SELECT c.id, c.type, c.period, c.amount, c.interest_waived,
                    CASE WHEN l.id IS NOT NULL AND l.term_months > 0
                        THEN l.amount::numeric / l.term_months ELSE 0 END AS capital_part,
                    CASE WHEN l.id IS NOT NULL
                        THEN l.amount::numeric * l.interest_rate / 100 ELSE 0 END AS interest_part
                FROM charges c
                LEFT JOIN loans l ON c.type = 'loan_payment'
                    AND l.user_id = c.user_id
                    AND l.status IN ('active', 'approved', 'completed', 'paid')
                    AND c.notes LIKE '%' || l.id::text || '%'
                WHERE c.group_id = $1 AND c.period <= $2
            ), components AS (
                SELECT id AS charge_id, period,
                    CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END AS type,
                    CASE WHEN type = 'loan_payment' THEN capital_part ELSE amount END AS billed,
                    CASE WHEN type = 'loan_payment' AND capital_part + interest_part > 0
                        THEN capital_part / (capital_part + interest_part) ELSE 1 END AS share
                FROM loan_data
                UNION ALL
                SELECT id, period, 'loan_interest',
                    CASE WHEN interest_waived THEN 0 ELSE interest_part END,
                    CASE WHEN capital_part + interest_part > 0
                        THEN interest_part / (capital_part + interest_part) ELSE 0 END
                FROM loan_data WHERE type = 'loan_payment'
            ), prior_applied AS (
                SELECT va.charge_id, va.amount - COALESCE(va.fine_amount, 0) AS amount
                FROM voucher_allocations va
                JOIN vouchers v ON v.id = va.voucher_id
                JOIN loan_data c ON c.id = va.charge_id
                WHERE v.date < $3
                UNION ALL
                SELECT it.to_charge_id, it.amount - COALESCE(it.fine_amount, 0)
                FROM internal_transfers it
                JOIN loan_data c ON c.id = it.to_charge_id
                WHERE it.group_id = $1 AND it.date < $3
            ), prior_by_charge AS (
                SELECT charge_id, SUM(amount) AS amount
                FROM prior_applied GROUP BY charge_id
            ), remaining AS (
                SELECT c.type, c.period,
                    GREATEST(0, c.billed - COALESCE(p.amount, 0) * c.share) AS amount
                FROM components c
                LEFT JOIN prior_by_charge p ON p.charge_id = c.charge_id
            )
            SELECT type,
                COALESCE(SUM(amount) FILTER (WHERE period = $2), 0) AS current_expected,
                COALESCE(SUM(amount) FILTER (WHERE period < $2), 0) AS overdue
            FROM remaining GROUP BY type
        `;

        // 2. Cobrado en caja según la fecha del comprobante, sin traspasos internos.
        const collectedQuery = `
            WITH loan_splits AS (
                SELECT 
                    va.id as va_id,
                    va.amount as va_amount,
                    va.fine_amount,
                    c.type,
                    l.amount as loan_amount,
                    l.interest_rate,
                    l.term_months,
                    CASE WHEN l.id IS NOT NULL AND l.term_months > 0 THEN 
                        (l.amount::numeric / l.term_months) 
                    ELSE 0 END as capital_per_month,
                    CASE WHEN l.id IS NOT NULL THEN 
                        (l.amount::numeric * l.interest_rate / 100) 
                    ELSE 0 END as interest_per_month
                FROM voucher_allocations va
                JOIN vouchers v ON va.voucher_id = v.id
                JOIN charges c ON va.charge_id = c.id
                LEFT JOIN loans l ON c.type = 'loan_payment' 
                    AND l.user_id = c.user_id 
                    AND l.status IN ('active', 'approved', 'completed', 'paid')
                    AND c.notes LIKE '%' || l.id::text || '%'
                WHERE c.group_id = $1
                  AND v.date >= $2
                  AND v.date <= $3
            ),
            combined AS (
                SELECT
                    CASE
                        WHEN type = 'loan_payment' THEN 'loan_capital'
                        ELSE type
                    END as type,
                    COALESCE(SUM(
                        CASE WHEN type = 'loan_payment' AND (capital_per_month + interest_per_month) > 0 THEN
                            (va_amount - COALESCE(fine_amount, 0)) * capital_per_month / (capital_per_month + interest_per_month)
                        ELSE va_amount - COALESCE(fine_amount, 0) END
                    ), 0) as total_collected,
                    COALESCE(SUM(fine_amount), 0) as total_fines
                FROM loan_splits
                GROUP BY CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END

                UNION ALL

                SELECT
                    'loan_interest' as type,
                    COALESCE(SUM(
                        CASE WHEN (capital_per_month + interest_per_month) > 0 THEN
                            (va_amount - COALESCE(fine_amount, 0)) * interest_per_month / (capital_per_month + interest_per_month)
                        ELSE 0 END
                    ), 0) as total_collected,
                    0 as total_fines
                FROM loan_splits
                WHERE type = 'loan_payment'
            )
            SELECT type, SUM(total_collected) as total_collected, SUM(total_fines) as total_fines
            FROM combined
            GROUP BY type
        `;

        // La liquidación salda el cargo destino en la fecha del traspaso. Se informa
        // aparte del efectivo: no se resta del aporte origen (ya cobrado en su fecha)
        // ni se suma una segunda vez al Capital Disponible.
        const settledQuery = `
            WITH transfer_splits AS (
                SELECT it.amount, it.fine_amount, c.type,
                    CASE WHEN l.id IS NOT NULL AND l.term_months > 0
                        THEN l.amount::numeric / l.term_months ELSE 0 END AS capital_part,
                    CASE WHEN l.id IS NOT NULL
                        THEN l.amount::numeric * l.interest_rate / 100 ELSE 0 END AS interest_part
                FROM internal_transfers it
                JOIN charges c ON c.id = it.to_charge_id AND c.group_id = $1
                LEFT JOIN loans l ON c.type = 'loan_payment'
                    AND l.user_id = c.user_id
                    AND l.status IN ('active', 'approved', 'completed', 'paid')
                    AND c.notes LIKE '%' || l.id::text || '%'
                WHERE it.group_id = $1 AND it.date >= $2 AND it.date <= $3
            ), combined AS (
                SELECT CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END AS type,
                    SUM(CASE WHEN type = 'loan_payment' AND capital_part + interest_part > 0
                        THEN (amount - COALESCE(fine_amount, 0)) * capital_part / (capital_part + interest_part)
                        ELSE amount - COALESCE(fine_amount, 0) END) AS total_settled,
                    SUM(COALESCE(fine_amount, 0)) AS total_fines
                FROM transfer_splits
                GROUP BY CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END
                UNION ALL
                SELECT 'loan_interest',
                    SUM(CASE WHEN capital_part + interest_part > 0
                        THEN (amount - COALESCE(fine_amount, 0)) * interest_part / (capital_part + interest_part)
                        ELSE 0 END),
                    0::numeric
                FROM transfer_splits WHERE type = 'loan_payment'
            )
            SELECT type, SUM(total_settled) AS total_settled,
                SUM(total_fines) AS total_fines
            FROM combined GROUP BY type
            HAVING COALESCE(SUM(total_settled), 0) <> 0
                OR COALESCE(SUM(total_fines), 0) <> 0
        `;

        // Solo los comprobantes aportan dinero nuevo. Un traspaso interno salda una
        // deuda con dinero ya ingresado; no puede aumentar ni reducir la caja.
        const globalCollectedQuery = `
            SELECT
                (SELECT COALESCE(SUM(amount), 0) FROM vouchers
                 WHERE group_id = $1 AND date <= $2)
                + (SELECT COALESCE(SUM(va.amount), 0)
                   FROM voucher_allocations va
                   JOIN vouchers v ON v.id = va.voucher_id
                   JOIN charges c ON c.id = va.charge_id
                   WHERE v.group_id IS NULL AND c.group_id = $1 AND v.date <= $2)
                AS total_collected_all_time
        `;

        const internalTransfersSummaryQuery = `
            SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total
            FROM internal_transfers
            WHERE group_id = $1 AND date >= $2 AND date <= $3
        `;

        const cashReconciliationQuery = `
            WITH per_voucher AS (
                SELECT v.id, v.amount,
                    COALESCE(SUM(va.amount), 0) AS assigned
                FROM vouchers v
                LEFT JOIN voucher_allocations va ON va.voucher_id = v.id
                WHERE v.group_id = $1 AND v.date >= $2 AND v.date <= $3
                GROUP BY v.id, v.amount
                UNION ALL
                -- Comprobantes históricos sin group_id: el cargo asignado identifica el grupo.
                SELECT v.id, SUM(va.amount), SUM(va.amount)
                FROM vouchers v
                JOIN voucher_allocations va ON va.voucher_id = v.id
                JOIN charges c ON c.id = va.charge_id
                WHERE v.group_id IS NULL AND c.group_id = $1
                  AND v.date >= $2 AND v.date <= $3
                GROUP BY v.id
            )
            SELECT COUNT(*) AS voucher_count,
                COALESCE(SUM(amount), 0) AS voucher_total,
                COALESCE(SUM(assigned), 0) AS assigned_total,
                COUNT(*) FILTER (WHERE ABS(amount - assigned) > 0.009) AS mismatched_count
            FROM per_voucher
        `;

        // Outflows: All loans disbursed (ALL statuses — the money left regardless)
        const globalDisbursedQuery = `
            SELECT COALESCE(SUM(amount), 0) as total_disbursed_all_time
            FROM loans
            WHERE group_id = $1 AND created_at <= $2
        `;

        // Loans disbursed THIS month specifically
        const monthlyDisbursedQuery = `
            SELECT COALESCE(SUM(amount), 0) as monthly_disbursed
            FROM loans
            WHERE group_id = $1 AND created_at >= $2 AND created_at <= $3
        `;

        // Total invested in extra activities (outflow)
        const totalInvestedQuery = `
            SELECT COALESCE(SUM(investment_cost), 0) as total_invested
            FROM extra_activities
            WHERE group_id = $1 AND created_at <= $2
        `;

        // Neto ALL-TIME de movimientos de liquidez no oficiales (modal de Movimientos en
        // Reportes): un 'in' suma efectivo, un 'out' lo reserva de inmediato, y lo que se
        // recupera de un 'out' (paid_amount) vuelve a caja. Hasta ahora esto solo entraba al
        // neto MENSUAL; ahora también al efectivo disponible (physicalCash) para que el
        // "capital disponible" refleje estos movimientos. Mismo corte de fecha (<= fin de mes).
        const globalMovementsQuery = `
            SELECT COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE 0 END), 0)
                 - COALESCE(SUM(CASE WHEN type = 'out' THEN amount ELSE 0 END), 0)
                 + COALESCE(SUM(CASE WHEN type = 'out' THEN paid_amount ELSE 0 END), 0)
                 -- Lo pagado con el ahorro de un socio no trae efectivo (se descuenta de su cierre).
                 - COALESCE((SELECT SUM(p.amount) FROM liquidity_movement_payments p
                              JOIN liquidity_movements pm ON pm.id = p.movement_id
                             WHERE pm.group_id = $1 AND pm.date <= $2 AND p.savings_user_id IS NOT NULL), 0)
                 AS movements_net
            FROM liquidity_movements
            WHERE group_id = $1 AND date <= $2
        `;

        // Entregas de cierre: son salidas de caja, no restas de los cobros históricos.
        // Una reversión restaura caja EN SU FECHA, sin borrar retrospectivamente
        // la salida del mes en que ocurrió la entrega original.
        const closeoutPayoutsQuery = `
            SELECT COALESCE(SUM(amount) FILTER (WHERE paid_at <= $2), 0)
                     - COALESCE(SUM(amount) FILTER (WHERE reversed_at <= $2), 0) AS all_time,
                   COALESCE(SUM(amount) FILTER (WHERE paid_at >= $3 AND paid_at <= $2), 0)
                     - COALESCE(SUM(amount) FILTER (WHERE reversed_at >= $3 AND reversed_at <= $2), 0) AS monthly
            FROM annual_closeout_payouts
            WHERE group_id = $1
        `;

        // Movimientos de liquidez de ESTE mes (período de origen): un ingreso suma completo,
        // un egreso resta su monto completo desde que se registra (se reserva de inmediato).
        const monthlyLiquidityMovementsQuery = `
            SELECT
                COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE 0 END), 0) as total_in,
                COALESCE(SUM(CASE WHEN type = 'out' THEN amount ELSE 0 END), 0) as total_out
            FROM liquidity_movements
            WHERE group_id = $1 AND period = $2
        `;

        // Pagos registrados contra egresos pendientes que cayeron EN ESTE mes (sin importar en
        // qué mes se registró el egreso original) -- así un egreso de junio que se paga en julio
        // "recupera" el capital en julio, no en junio.
        const monthlyLiquidityPaymentsQuery = `
            SELECT COALESCE(SUM(p.amount), 0) as total_paid
            FROM liquidity_movement_payments p
            JOIN liquidity_movements m ON p.movement_id = m.id
            WHERE m.group_id = $1 AND to_char(p.paid_at, 'YYYY-MM') = $2
              AND p.savings_user_id IS NULL
        `;

        // Remaining balance on active/approved loans (for reference)
        const globalRemainingQuery = `
            SELECT COALESCE(SUM(
                l.amount - COALESCE(paid_capital.total_capital_paid, 0)
            ), 0) as remaining_balance
            FROM loans l
            LEFT JOIN LATERAL (
                SELECT COALESCE(SUM(amt), 0) as total_capital_paid
                FROM (
                    SELECT
                        -- Un cargo loan_capital ya es 100% capital -- no se vuelve a partir
                        -- proporcionalmente (esa fórmula es solo para el loan_payment
                        -- histórico combinado).
                        CASE
                            WHEN c.type = 'loan_capital' THEN va.amount - COALESCE(va.fine_amount, 0)
                            WHEN l.term_months > 0 AND (l.amount::numeric / l.term_months + l.amount::numeric * l.interest_rate / 100) > 0
                            THEN (va.amount - COALESCE(va.fine_amount, 0)) * (l.amount::numeric / l.term_months) / (l.amount::numeric / l.term_months + l.amount::numeric * l.interest_rate / 100)
                            ELSE va.amount - COALESCE(va.fine_amount, 0)
                        END as amt
                    FROM voucher_allocations va
                    JOIN vouchers v ON va.voucher_id = v.id
                    JOIN charges c ON va.charge_id = c.id
                    WHERE c.type IN ('loan_payment', 'loan_capital')
                      AND c.user_id = l.user_id
                      AND c.notes LIKE '%' || l.id::text || '%'
                      AND v.date <= $2

                    UNION ALL

                    -- Capital saldado con ahorro (Panel de Suspensión, settleMemberSavings) --
                    -- nunca genera un voucher, solo una fila en internal_transfers, así que
                    -- sin esto el préstamo se queda "pendiente" para siempre aunque el cargo
                    -- ya esté paid (ver discrepancia Capital Disponible + Saldo Pendiente +
                    -- Movimientos != Recaudación Anual).
                    SELECT
                        CASE
                            WHEN c2.type = 'loan_capital' THEN it.amount
                            WHEN l.term_months > 0 AND (l.amount::numeric / l.term_months + l.amount::numeric * l.interest_rate / 100) > 0
                            THEN it.amount * (l.amount::numeric / l.term_months) / (l.amount::numeric / l.term_months + l.amount::numeric * l.interest_rate / 100)
                            ELSE it.amount
                        END as amt
                    FROM internal_transfers it
                    JOIN charges c2 ON c2.id = it.to_charge_id
                    WHERE c2.type IN ('loan_payment', 'loan_capital')
                      AND c2.user_id = l.user_id
                      AND c2.notes LIKE '%' || l.id::text || '%'
                      AND it.date <= $2
                ) combined_payments
            ) paid_capital ON true
            WHERE l.group_id = $1
              AND l.created_at <= $2
              AND l.status IN('approved', 'active', 'completed', 'paid')
        `;

        // 5. Recaudación anual real, por fecha de comprobante (sin compensaciones).
        const yearStart = new Date(year, 0, 1);
        const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);
        const yearlyBreakdownQuery = `
            WITH loan_splits AS (
                SELECT 
                    va.amount as va_amount,
                    va.fine_amount,
                    c.type,
                    CASE WHEN l.id IS NOT NULL AND l.term_months > 0 THEN 
                        (l.amount::numeric / l.term_months) 
                    ELSE 0 END as capital_per_month,
                    CASE WHEN l.id IS NOT NULL THEN 
                        (l.amount::numeric * l.interest_rate / 100) 
                    ELSE 0 END as interest_per_month
                FROM voucher_allocations va
                JOIN vouchers v ON va.voucher_id = v.id
                JOIN charges c ON va.charge_id = c.id
                LEFT JOIN loans l ON c.type = 'loan_payment' 
                    AND l.user_id = c.user_id 
                    AND l.status IN ('active', 'approved', 'completed', 'paid')
                    AND c.notes LIKE '%' || l.id::text || '%'
                WHERE c.group_id = $1
                  AND v.date >= $2 AND v.date <= $3
            ),
            combined AS (
                SELECT
                    CASE
                        WHEN type = 'loan_payment' THEN 'loan_capital'
                        ELSE type
                    END as type,
                    COALESCE(SUM(
                        CASE WHEN type = 'loan_payment' AND (capital_per_month + interest_per_month) > 0 THEN
                            (va_amount - COALESCE(fine_amount, 0)) * capital_per_month / (capital_per_month + interest_per_month)
                        ELSE va_amount - COALESCE(fine_amount, 0) END
                    ), 0) as total,
                    COALESCE(SUM(fine_amount), 0) as total_fines
                FROM loan_splits
                GROUP BY CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END

                UNION ALL

                SELECT
                    'loan_interest' as type,
                    COALESCE(SUM(
                        CASE WHEN (capital_per_month + interest_per_month) > 0 THEN
                            (va_amount - COALESCE(fine_amount, 0)) * interest_per_month / (capital_per_month + interest_per_month)
                        ELSE 0 END
                    ), 0) as total,
                    0 as total_fines
                FROM loan_splits
                WHERE type = 'loan_payment'
            )
            SELECT type, SUM(total) as total, SUM(total_fines) as total_fines
            FROM combined
            GROUP BY type
        `;

        // 6. Yearly BILLED — what was expected for the whole year (charges created)
        const yearlyBilledQuery = `
            WITH loan_data AS (
                SELECT
                    c.type,
                    c.amount as charge_amount,
                    c.interest_waived,
                    CASE WHEN l.id IS NOT NULL AND l.term_months > 0 THEN
                        (l.amount::numeric / l.term_months)
                    ELSE 0 END as capital_per_month,
                    CASE WHEN l.id IS NOT NULL THEN
                        (l.amount::numeric * l.interest_rate / 100)
                    ELSE 0 END as interest_per_month
                FROM charges c
                LEFT JOIN loans l ON c.type = 'loan_payment'
                    AND l.user_id = c.user_id
                    AND l.status IN ('active', 'approved', 'completed', 'paid')
                    AND c.notes LIKE '%' || l.id::text || '%'
                WHERE c.group_id = $1 AND c.period >= $2 AND c.period <= $3
            ),
            combined AS (
                SELECT
                    CASE
                        WHEN type = 'loan_payment' THEN 'loan_capital'
                        ELSE type
                    END as type,
                    SUM(
                        CASE
                            WHEN type = 'loan_payment' THEN capital_per_month
                            ELSE charge_amount
                        END
                    ) as total_billed
                FROM loan_data
                GROUP BY CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END

                UNION ALL

                SELECT
                    'loan_interest' as type,
                    SUM(CASE WHEN interest_waived THEN 0 ELSE interest_per_month END) as total_billed
                FROM loan_data
                WHERE type = 'loan_payment'
            )
            SELECT type, SUM(total_billed) as total_billed
            FROM combined
            GROUP BY type
        `;

        const yearStartMonth = `${year}-01`;
        const yearEndMonth = `${year}-12`;
        // These adjustments are simulation-only. They deliberately stay out of the
        // cash-flow queries above, so they can never change Capital Disponible.
        const interestSimulationByTargetQuery = `
            SELECT target, COALESCE(SUM(amount), 0) AS total
            FROM interest_simulation_adjustments
            WHERE group_id = $1 AND effective_date >= $2 AND effective_date <= $3
            GROUP BY target
        `;

        const [expectedRes, collectedRes, globalCollRes, transferSummaryRes, cashReconciliationRes, globalDisbursedRes, monthlyDisbursedRes, globalRemainingRes, yearlyRes, yearlyBilledRes, totalInvestedRes, monthlyLiquidityRes, monthlyLiquidityPaymentsRes, globalMovementsRes, monthlyInterestSimulationRes, yearlyInterestSimulationRes, monthlySettledRes, yearlySettledRes, closeoutPayoutsRes] = await Promise.all([
            this.db.query(monthlyExpectedQuery, [groupId, month, startDate]),
            this.db.query(collectedQuery, [groupId, startDate, endDate]),
            this.db.query(globalCollectedQuery, [groupId, endDate]),
            this.db.query(internalTransfersSummaryQuery, [groupId, startDate, endDate]),
            this.db.query(cashReconciliationQuery, [groupId, startDate, endDate]),
            this.db.query(globalDisbursedQuery, [groupId, endDate]),
            this.db.query(monthlyDisbursedQuery, [groupId, startDate, endDate]),
            this.db.query(globalRemainingQuery, [groupId, endDate]),
            this.db.query(yearlyBreakdownQuery, [groupId, yearStart, yearEnd]),
            this.db.query(yearlyBilledQuery, [groupId, yearStartMonth, yearEndMonth]),
            this.db.query(totalInvestedQuery, [groupId, endDate]),
            this.db.query(monthlyLiquidityMovementsQuery, [groupId, month]),
            this.db.query(monthlyLiquidityPaymentsQuery, [groupId, month]),
            this.db.query(globalMovementsQuery, [groupId, endDate]),
            this.db.query(interestSimulationByTargetQuery, [groupId, startDate, endDate]),
            this.db.query(interestSimulationByTargetQuery, [groupId, yearStart, yearEnd]),
            this.db.query(settledQuery, [groupId, startDate, endDate]),
            this.db.query(settledQuery, [groupId, yearStart, yearEnd]),
            this.db.query(closeoutPayoutsQuery, [groupId, endDate, startDate]),
        ]);

        const readSimulation = (rows: any[]) => rows.reduce((totals, row) => ({
            ...totals,
            [row.target]: Number(row.total || 0),
        }), { collected: 0, planned: 0 } as { collected: number; planned: number });
        const monthlyInterestSimulation = readSimulation(monthlyInterestSimulationRes.rows);
        const yearlyInterestSimulation = readSimulation(yearlyInterestSimulationRes.rows);

        const projected = expectedRes.rows.map(row => ({
            type: row.type,
            total_projected: String(row.current_expected || 0),
        }));
        const overdue = expectedRes.rows.map(row => ({
            type: row.type,
            total_overdue: String(row.overdue || 0),
        }));

        const collected = collectedRes.rows;

        const totalCollectedAllTime = Number(globalCollRes.rows[0].total_collected_all_time || 0);
        const totalDisbursedAllTime = Number(globalDisbursedRes.rows[0].total_disbursed_all_time || 0);
        const monthlyDisbursed = Number(monthlyDisbursedRes.rows[0].monthly_disbursed || 0);
        const remainingBalance = Number(globalRemainingRes.rows[0].remaining_balance || 0);
        const totalInvested = Number(totalInvestedRes.rows[0].total_invested || 0);
        const monthlyLiquidityIn = Number(monthlyLiquidityRes.rows[0].total_in || 0);
        const monthlyLiquidityOut = Number(monthlyLiquidityRes.rows[0].total_out || 0);
        const monthlyLiquidityPaid = Number(monthlyLiquidityPaymentsRes.rows[0].total_paid || 0);
        const monthlyLiquidityNet = monthlyLiquidityIn - monthlyLiquidityOut + monthlyLiquidityPaid;
        const movementsNet = Number(globalMovementsRes.rows[0].movements_net || 0);
        const closeoutPayoutsAllTime = Number(closeoutPayoutsRes.rows[0]?.all_time || 0);
        const closeoutPayoutsMonthly = Number(closeoutPayoutsRes.rows[0]?.monthly || 0);
        // Ahorro extra (docs/ahorro-extra.md): las entregas de retiro salen de caja y las ventas
        // externas de actividades entran, hasta el fin del mes consultado. Misma fórmula que
        // LoansService.getLiquidity (capital/group-cash.ts).
        const capitalFlows = await capitalCashFlows(this.db, groupId, endDate);
        // Gestión entregada a la administración cada mes (docs/pago-de-gestion.md): sale de la caja
        // el día del corte (los pagos de gestión entraron con sus comprobantes).
        const adminFeePayouts = await adminFeePayoutsOut(this.db, groupId, endDate, startDate);
        // Multas al Fondo SOMA (docs/multas-al-fondo-soma.md): salen de la caja el día en que se cobraron.
        const somaFines = await somaFinesOut(this.db, groupId, endDate, startDate);
        // Efectivo físico en caja = recaudado − prestado − invertido en actividades + neto de
        // movimientos no oficiales (in/out del modal de Reportes). Es el "capital disponible"
        // real para prestar o invertir hoy (no incluye lo que aún deben los socios).
        const physicalCash = Math.max(0, totalCollectedAllTime - totalDisbursedAllTime - totalInvested + movementsNet - closeoutPayoutsAllTime
            - capitalFlows.withdrawalsDelivered + capitalFlows.externalSales - adminFeePayouts.allTime - somaFines.allTime);
        // Patrimonio total = efectivo + saldo pendiente de préstamos (dinero que retornará).
        const availableLiquidity = physicalCash + remainingBalance;

        return {
            projected,
            overdue,
            collected,
            settled: monthlySettledRes.rows,
            internalTransfers: {
                count: Number(transferSummaryRes.rows[0]?.count || 0),
                total: Number(transferSummaryRes.rows[0]?.total || 0),
            },
            cashReconciliation: {
                voucherCount: Number(cashReconciliationRes.rows[0]?.voucher_count || 0),
                voucherTotal: Number(cashReconciliationRes.rows[0]?.voucher_total || 0),
                assignedTotal: Number(cashReconciliationRes.rows[0]?.assigned_total || 0),
                mismatchedCount: Number(cashReconciliationRes.rows[0]?.mismatched_count || 0),
            },
            global: {
                availableLiquidity,
                physicalCash,
                totalCollectedAllTime,
                totalDisbursedAllTime,
                totalInvested,
                monthlyDisbursed,
                remainingBalance,
                monthlyLiquidityNet,
                closeoutPayoutsAllTime,
                closeoutPayoutsMonthly,
                adminFeePayoutsAllTime: adminFeePayouts.allTime,
                adminFeePayoutsMonthly: adminFeePayouts.inRange,
                somaFinesAllTime: somaFines.allTime,
                somaFinesMonthly: somaFines.inRange,
                extraSavingsWithdrawalsAllTime: capitalFlows.withdrawalsDelivered,
                activityExternalSalesAllTime: capitalFlows.externalSales,
            },
            yearlyBreakdown: yearlyRes.rows,
            yearlySettled: yearlySettledRes.rows,
            yearlyBilled: yearlyBilledRes.rows,
            interestSimulation: { monthly: monthlyInterestSimulation, yearly: yearlyInterestSimulation },
        };
    }

    async getInterestDistribution(groupId: string, year: number) {
        const group = await this.assertGroupCycle(groupId, year);
        const policy = group.annual_rules;
        const yearStart = new Date(year, 0, 1);
        const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);

        // 1. Get all group members with full name
        const membersQuery = `
            SELECT u.id, gm.status,
                   CONCAT_WS(' - ',
                     NULLIF(TRIM(CONCAT_WS(' ', u.second_name, u.second_last_name)), ''),
                     NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.middle_name)), '')
                   ) as full_name
            FROM group_members gm
            JOIN users u ON gm.user_id = u.id
            WHERE gm.group_id = $1
            ORDER BY u.second_name, u.second_last_name, u.first_name, u.middle_name
        `;

        // 2. Interest generated per member (from their loans — payments received during the year)
        //    "Interest generated by member X" = interest portion of all payments on X's loans
        const interestQuery = `
            WITH loan_payments AS (
                SELECT
                    l.user_id,
                    va.amount as va_amount,
                    va.fine_amount,
                    CASE WHEN l.term_months > 0 THEN (l.amount::numeric / l.term_months) ELSE 0 END as capital_per_month,
                    (l.amount::numeric * l.interest_rate / 100) as interest_per_month
                FROM voucher_allocations va
                JOIN vouchers v ON va.voucher_id = v.id
                JOIN charges c ON va.charge_id = c.id
                JOIN loans l ON c.type = 'loan_payment'
                    AND l.user_id = c.user_id
                    AND l.status IN ('active', 'approved', 'completed', 'paid')
                    AND c.notes LIKE '%' || l.id::text || '%'
                WHERE c.group_id = $1
                  AND v.date >= $2 AND v.date <= $3
            ),
            -- Cargos loan_interest nuevos (ya son 100% interés, no hay nada que partir).
            interest_charge_payments AS (
                SELECT c.user_id, va.amount - COALESCE(va.fine_amount, 0) as interest_amt
                FROM voucher_allocations va
                JOIN vouchers v ON va.voucher_id = v.id
                JOIN charges c ON va.charge_id = c.id
                WHERE c.group_id = $1 AND c.type = 'loan_interest'
                  AND v.date >= $2 AND v.date <= $3
            ),
            combined AS (
                SELECT
                    user_id,
                    CASE WHEN (capital_per_month + interest_per_month) > 0 THEN
                        (va_amount - COALESCE(fine_amount, 0)) * interest_per_month / (capital_per_month + interest_per_month)
                    ELSE 0 END as amt
                FROM loan_payments

                UNION ALL

                SELECT user_id, interest_amt as amt FROM interest_charge_payments

                UNION ALL

                -- Traspasos internos (liquidación de ahorro) que saldaron directamente un
                -- cargo loan_interest: 100% interés, sin partir (igual que
                -- interest_charge_payments), restando la multa incluida en el traspaso
                -- (fine_amount) -- esa parte no es interés generado, es una penalización.
                -- Es interés liquidado para distribución, NO ingreso nuevo de caja. Solo
                -- cubre el tipo loan_interest ya propio (post "Valores Independientes") --
                -- un loan_payment histórico combinado pagado vía traspaso es un caso
                -- residual no cubierto aquí, igual que en el resto de este método.
                SELECT to_user_id as user_id, amount - COALESCE(fine_amount, 0) as amt
                FROM internal_transfers
                WHERE group_id = $1 AND to_type = 'loan_interest'
                  AND date >= $2 AND date <= $3
            )
            SELECT user_id, COALESCE(SUM(amt), 0) as interest_generated
            FROM combined
            GROUP BY user_id
        `;

        // 3. Interest still PENDING per member -- suma, cargo por cargo, del interés que
        //    aún falta cobrar en las cuotas loan_payment NO pagadas de sus préstamos
        //    activos/aprobados. A diferencia de la fórmula anterior (interés teórico total
        //    del préstamo menos todo lo cobrado históricamente), esta va cuota por cuota
        //    para poder excluir limpiamente las que tienen `interest_waived` (condonadas
        //    desde el panel de Suspensión, ver LoansService.waiveLoanInterest) sin afectar
        //    el interés ya efectivamente cobrado en cuotas parciales.
        const pendingInterestQuery = `
            WITH active_loans AS (
                SELECT
                    l.id as loan_id,
                    l.user_id,
                    CASE WHEN l.term_months > 0 THEN (l.amount::numeric / l.term_months) ELSE 0 END as capital_per_month,
                    (l.amount::numeric * l.interest_rate / 100) as interest_per_month
                FROM loans l
                WHERE l.group_id = $1 AND l.status IN ('active', 'approved')
            ),
            pending_charges AS (
                SELECT
                    c.id as charge_id,
                    al.user_id,
                    al.capital_per_month,
                    al.interest_per_month,
                    c.interest_waived
                FROM active_loans al
                JOIN charges c ON c.loan_id = al.loan_id AND c.type = 'loan_payment' AND c.status IN ('pending', 'partial')
            ),
            collected_interest_on_partial AS (
                SELECT
                    pc.charge_id,
                    COALESCE(SUM(
                        CASE WHEN (pc.capital_per_month + pc.interest_per_month) > 0 THEN
                            (va.amount - COALESCE(va.fine_amount, 0)) * pc.interest_per_month / (pc.capital_per_month + pc.interest_per_month)
                        ELSE 0 END
                    ), 0) as collected_interest
                FROM pending_charges pc
                JOIN voucher_allocations va ON va.charge_id = pc.charge_id
                GROUP BY pc.charge_id
            ),
            -- Cargos loan_interest nuevos, aún pendientes: el pendiente es directo
            -- (amount - paid_amount), no hace falta partir nada.
            pending_interest_charges AS (
                SELECT c.user_id, c.amount, c.paid_amount, c.interest_waived
                FROM charges c
                JOIN loans l ON c.loan_id = l.id
                WHERE l.group_id = $1 AND l.status IN ('active', 'approved')
                  AND c.type = 'loan_interest' AND c.status IN ('pending', 'partial')
            ),
            combined AS (
                SELECT
                    pc.user_id,
                    CASE WHEN pc.interest_waived THEN 0
                         ELSE GREATEST(pc.interest_per_month - COALESCE(ci.collected_interest, 0), 0)
                    END as amt
                FROM pending_charges pc
                LEFT JOIN collected_interest_on_partial ci ON ci.charge_id = pc.charge_id

                UNION ALL

                SELECT
                    pic.user_id,
                    CASE WHEN pic.interest_waived THEN 0
                         ELSE GREATEST(pic.amount - COALESCE(pic.paid_amount, 0), 0)
                    END as amt
                FROM pending_interest_charges pic
            )
            SELECT user_id, COALESCE(SUM(amt), 0) as pending_interest
            FROM combined
            GROUP BY user_id
        `;

        // 4. Ahorro actual por socio: total en cuotas (type='fee') pagadas, neto de lo que
        //    ya se haya reclasificado contra deuda vía internal_transfers (Panel de
        //    Suspensión, ver settleMemberSavings) -- mismo criterio de "ahorro reclamable"
        //    que SuspensionTab.tsx computeMemberSuspension, pero para todos los socios del
        //    grupo, no solo el que se está evaluando para suspender. No está acotado por
        //    año (a diferencia del interés): es el ahorro acumulado a la fecha, en vivo.
        const ahorroQuery = `
            SELECT c.user_id,
                   COALESCE(SUM(GREATEST(
                       COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0) - COALESCE(it.transferred_out, 0),
                       0
                   )), 0) as ahorro
            FROM charges c
            LEFT JOIN (
                SELECT from_charge_id, SUM(amount) as transferred_out
                FROM internal_transfers
                GROUP BY from_charge_id
            ) it ON it.from_charge_id = c.id
            WHERE c.group_id = $1 AND c.type = 'fee' AND c.status = 'paid'
            GROUP BY c.user_id
        `;

        // El ahorro voluntario de diciembre (charges.voluntary, docs/ahorro-voluntario-diciembre.md)
        // se devuelve en el cierre pero NO pesa en el reparto del interés: queda fuera de los aportes.
        // Historical paid principal, not the currently reclaimable balance. The
        // source charge is untouched by a settlement transfer, so suspended members
        // keep their original contribution. Fine allocations are never principal.
        // Voucher dates make past-year consultations independent of later payments;
        // legacy charges without allocation rows fall back to their recorded balance.
        const contributionsQuery = `
            WITH paid AS (
                SELECT c.user_id, c.type,
                       GREATEST(va.amount - COALESCE(va.fine_amount, 0), 0) AS principal
                FROM charges c
                JOIN voucher_allocations va ON va.charge_id = c.id
                JOIN vouchers v ON v.id = va.voucher_id
                WHERE c.group_id = $1 AND c.type IN ('fee', 'agasajo') AND NOT c.voluntary
                  AND v.date <= $2
                UNION ALL
                SELECT c.user_id, c.type,
                       GREATEST(COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0), 0) AS principal
                FROM charges c
                WHERE c.group_id = $1 AND c.type IN ('fee', 'agasajo') AND NOT c.voluntary
                  AND c.period < $3
                  AND NOT EXISTS (SELECT 1 FROM voucher_allocations va WHERE va.charge_id = c.id)
            )
            SELECT user_id,
                   COALESCE(SUM(principal) FILTER (WHERE type = 'fee'), 0) AS fee_contributions,
                   COALESCE(SUM(principal) FILTER (WHERE type = 'agasajo'), 0) AS agasajo_contributions
            FROM paid
            GROUP BY user_id
        `;

        // Manual simulation adjustments are group-level rather than member-level.
        // They change the fund being projected, never vouchers, charges, or cash.
        const simulationQuery = `
            SELECT target, COALESCE(SUM(amount), 0) AS total
            FROM interest_simulation_adjustments
            WHERE group_id = $1 AND effective_date >= $2 AND effective_date <= $3
            GROUP BY target
        `;

        const [membersRes, interestRes, pendingRes, ahorroRes, simulationRes, contributionsRes] = await Promise.all([
            this.db.query(membersQuery, [groupId]),
            this.db.query(interestQuery, [groupId, yearStart, yearEnd]),
            this.db.query(pendingInterestQuery, [groupId]),
            this.db.query(ahorroQuery, [groupId]),
            this.db.query(simulationQuery, [groupId, yearStart, yearEnd]),
            this.db.query(contributionsQuery, [groupId, yearEnd, `${year + 1}-01`])
        ]);

        const members = membersRes.rows;
        const interestMap: Record<string, number> = {};
        for (const row of interestRes.rows) {
            interestMap[row.user_id] = Number(row.interest_generated || 0);
        }
        const pendingMap: Record<string, number> = {};
        for (const row of pendingRes.rows) {
            pendingMap[row.user_id] = Number(row.pending_interest || 0);
        }
        const ahorroMap: Record<string, number> = {};
        for (const row of ahorroRes.rows) {
            ahorroMap[row.user_id] = Number(row.ahorro || 0);
        }
        const contributionMap = new Map<string, { fee: number; agasajo: number }>();
        for (const row of contributionsRes.rows) {
            contributionMap.set(row.user_id, {
                fee: Number(row.fee_contributions || 0),
                agasajo: Number(row.agasajo_contributions || 0),
            });
        }

        const simulation = simulationRes.rows.reduce((totals: { collected: number; planned: number }, row: any) => ({
            ...totals,
            [row.target]: Number(row.total || 0),
        }), { collected: 0, planned: 0 });
        const totalMembers = members.length;
        const automaticInterestCollected = Object.values(interestMap).reduce((a, b) => a + b, 0);
        const automaticInterestPending = Object.values(pendingMap).reduce((a, b) => a + b, 0);
        // `planned` adjusts the annual interest target, not its remaining balance.
        // The balance must stay consistent with the summary card: adjusted plan minus
        // adjusted collected. If equal deltas are applied to both, the pending amount
        // rightly stays unchanged.
        const totalInterestCollected = Math.max(0, automaticInterestCollected + simulation.collected);
        const totalInterestPlanned = Math.max(0, automaticInterestCollected + automaticInterestPending + simulation.planned);
        const totalInterestPending = Math.max(0, totalInterestPlanned - totalInterestCollected);
        const totalAhorro = Object.values(ahorroMap).reduce((a, b) => a + b, 0);

        const participants = members.map((member: any) => ({
            userId: member.id,
            fullName: member.full_name,
            status: member.status,
            feeContributions: contributionMap.get(member.id)?.fee || 0,
            agasajoContributions: contributionMap.get(member.id)?.agasajo || 0,
            interestGenerated: interestMap[member.id] || 0,
            interestPending: pendingMap[member.id] || 0,
            ahorro: ahorroMap[member.id] || 0,
        }));

        if (usesCapitalBooks((group as { capital_books?: boolean }).capital_books)) {
            const people = participants as InterestParticipant[];
            const rules = policy as AnnualPolicy | undefined;
            const close = await this.capitalCloseout(groupId, people.map((p) => p.userId), Number(annualPolicy(rules).rewardPercent ?? 0));
            const attribution: InterestAttribution = Object.fromEntries(
                Object.values(close.members).map((m) => [m.userId, { fee: m.feeInterest, agasajo: m.agasajoInterest }]),
            );
            const dollars = (c: number) => c / 100;
            return {
                year,
                asOf: new Date().toISOString(),
                totalMembers,
                totalInterestCollected: dollars(close.totalEarned),
                totalInterestPending: roundCents(automaticInterestPending),
                totalAhorro: roundCents(totalAhorro),
                // Los ajustes de simulación no se pueden atribuir a una bolsa: no aplican en 2027+.
                simulation: { collected: 0, planned: 0 },
                capitalBooks: {
                    totalEarned: dollars(close.totalEarned),
                    rewardPercent: close.rewardPercent,
                    pool: dollars(close.pool),
                    earnedByBucket: Object.fromEntries(Object.entries(close.earnedByBucket).map(([k, v]) => [k, dollars(v)])),
                    poolByBucket: Object.fromEntries(Object.entries(close.poolByBucket).map(([k, v]) => [k, dollars(v)])),
                },
                current: calculateInterestDistribution(people, 0, false, rules, attribution),
                future: calculateInterestDistribution(people, 0, true, rules, attribution),
            };
        }

        return {
            year,
            // The report is computed live. Including this timestamp lets the UI clearly
            // distinguish a consultation from an executed year-end distribution.
            asOf: new Date().toISOString(),
            totalMembers,
            totalInterestCollected: roundCents(totalInterestCollected),
            totalInterestPending: roundCents(totalInterestPending),
            totalAhorro: roundCents(totalAhorro),
            simulation: {
                collected: roundCents(Number(simulation.collected)),
                planned: roundCents(Number(simulation.planned)),
            },
            current: calculateInterestDistribution(participants, totalInterestCollected, false, policy),
            future: calculateInterestDistribution(participants, totalInterestCollected + totalInterestPending, true, policy),
        };
    }

    async getChargesByGroup(groupId: string) {
        const result = await this.db.query(
            `SELECT c.*,
                    u.first_name,
                    u.middle_name as second_name,
                    u.second_name as last_name,
                    u.second_last_name,
                    u.telefono,
                    COALESCE(it.transferred_out, 0) as transferred_out
             FROM charges c
             LEFT JOIN users u ON c.user_id = u.id
             LEFT JOIN (
                 SELECT from_charge_id, SUM(amount) as transferred_out
                 FROM internal_transfers
                 GROUP BY from_charge_id
             ) it ON it.from_charge_id = c.id
             WHERE c.group_id = $1
             ORDER BY c.due_date DESC, u.second_name, u.first_name`,
            [groupId]
        );
        return result.rows;
    }

    async getChargesByUser(userId: string) {
        const result = await this.db.query(
            `SELECT c.*, g.name as group_name
             FROM charges c
             LEFT JOIN savings_groups g ON c.group_id = g.id
             WHERE c.user_id = $1
             ORDER BY c.due_date DESC`,
            [userId]
        );
        return result.rows;
    }

    async getChargesByUserInGroup(userId: string, groupId: string) {
        const result = await this.db.query(
            `SELECT c.*, g.name as group_name
             FROM charges c
             LEFT JOIN savings_groups g ON c.group_id = g.id
             WHERE c.user_id = $1 AND c.group_id = $2
             ORDER BY c.due_date DESC`,
            [userId, groupId]
        );
        return this.withAdminFeeCover(result.rows);
    }

    /**
     * Marca cada gestión ya entregada a la administración (docs/pago-de-gestion.md):
     * `admin_fee_settled`, y lo que de ella sigue cubierto con el ahorro de cuota del socio
     * (`admin_fee_cover_fee`), con el de agasajo (`admin_fee_cover_agasajo`) o con dinero del
     * grupo (`admin_fee_cover_fund`).
     */
    private async withAdminFeeCover<T extends { id: string; type?: string }>(rows: T[]): Promise<T[]> {
        const ids = rows.filter((r) => r.type === 'adminFee').map((r) => r.id);
        if (!ids.length || !(await adminFeePayoutsReady(this.db))) return rows;
        const res = await this.db.query(
            `SELECT charge_id, fee_out::text AS fee, agasajo_out::text AS agasajo, fund_out::text AS fund
               FROM admin_fee_advances WHERE charge_id = ANY($1::uuid[])`, [ids]);
        const cover = new Map((res.rows as { charge_id: string; fee: string; agasajo: string; fund: string }[]).map((r) => [r.charge_id, r]));
        return rows.map((row) => {
            const c = cover.get(row.id);
            return c ? {
                ...row,
                admin_fee_settled: true,
                admin_fee_cover_fee: Number(c.fee),
                admin_fee_cover_agasajo: Number(c.agasajo),
                admin_fee_cover_fund: Number(c.fund),
            } : row;
        });
    }

    /** Historial individual de solo lectura. Las fechas de cobro salen del comprobante,
     * no del vencimiento ni de updated_at del cargo. Los traspasos internos se separan
     * para no contarlos como un nuevo ingreso de caja. */
    async getMemberReport(groupId: string, userId: string) {
        const params = [groupId, userId];
        const [charges, payments, transfers, loans] = await Promise.all([
            this.db.query(
                `SELECT c.id, c.type, c.amount, c.paid_amount, c.fine_amount, c.status, c.period,
                        c.due_date, c.paid_at, c.created_at, c.notes, c.loan_id, c.interest_waived,
                        c.source_charge_id, source.type AS source_type, source.period AS source_period,
                        source.amount AS source_amount, source.due_date AS source_due_date,
                        source.paid_at AS source_paid_at, source.notes AS source_notes,
                        source.loan_id AS source_loan_id
                 FROM charges c LEFT JOIN charges source ON source.id = c.source_charge_id
                 WHERE c.group_id = $1 AND c.user_id = $2
                 ORDER BY c.due_date DESC, c.created_at DESC`, params),
            this.db.query(
                `SELECT va.id, va.charge_id, va.amount, COALESCE(va.fine_amount, 0) AS fine_amount,
                        v.id AS voucher_id, v.date AS paid_at, v.transaction_id, v.bank_name, v.notes AS voucher_notes,
                        v.amount AS voucher_amount, v.url AS voucher_url,
                        (SELECT i.id FROM whatsapp_receipt_intakes i WHERE i.voucher_id = v.id ORDER BY i.received_at DESC LIMIT 1) AS intake_id,
                        v.origin_name, v.destination_name
                 FROM voucher_allocations va
                 JOIN charges c ON c.id = va.charge_id
                 JOIN vouchers v ON v.id = va.voucher_id
                 WHERE c.group_id = $1 AND c.user_id = $2
                 ORDER BY v.date DESC, v.created_at DESC, va.id DESC`, params),
            this.db.query(
                `SELECT it.id, it.to_charge_id AS charge_id, it.amount,
                        COALESCE(it.fine_amount, 0) AS fine_amount, it.date AS applied_at
                 FROM internal_transfers it
                 JOIN charges c ON c.id = it.to_charge_id
                 WHERE c.group_id = $1 AND c.user_id = $2
                 ORDER BY it.date DESC, it.created_at DESC`, params),
            this.db.query(
                `SELECT l.id, l.amount, l.original_amount, l.interest_rate, l.term_months,
                        l.status, l.created_at, l.notes,
                        CASE WHEN EXISTS (SELECT 1 FROM charges c WHERE c.loan_id = l.id)
                              AND NOT EXISTS (SELECT 1 FROM charges c WHERE c.loan_id = l.id AND c.status <> 'paid')
                             THEN 'paid' ELSE l.status END AS effective_status
                 FROM loans l WHERE l.group_id = $1 AND l.user_id = $2
                 ORDER BY l.created_at DESC`, params),
        ]);
        return { charges: charges.rows, payments: payments.rows, transfers: transfers.rows, loans: loans.rows };
    }
}
