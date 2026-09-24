import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, computeFineBase } from '../notifications/fine-utils';

// Reportes / métricas de SOLO LECTURA del panel admin (recaudado mensual y global,
// liquidez, distribución de interés, historial de comprobantes). Extraído de
// ChargesService para adelgazar ese archivo -- el SQL es idéntico, sin cambio de
// comportamiento (verificado con un diff de la salida real de los 5 endpoints).
const roundCents = (n: number): number => Math.round(n * 100) / 100;
const VOUCHER_HISTORY_GLOBAL_LIMIT = 300;

@Injectable()
export class ChargesReportsService {
    constructor(private db: DatabaseService) { }

    async getInterestSimulationAdjustments(groupId: string, year?: number) {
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
                            'member_name', TRIM(CONCAT(u.first_name, ' ', u.middle_name, ' ', u.second_name, ' ', u.second_last_name))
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

            UNION ALL

            SELECT
                CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END as type,
                COALESCE(SUM(amount - COALESCE(fine_amount, 0)), 0) as total_paid,
                COALESCE(SUM(fine_amount), 0) as total_fines,
                0 as payment_count
            FROM internal_transfers
            WHERE group_id = $1 AND date >= $2 AND date <= $3
            GROUP BY CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END

            UNION ALL

            SELECT
                CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END as type,
                -COALESCE(SUM(amount), 0) as total_paid,
                0 as total_fines,
                0 as payment_count
            FROM internal_transfers
            WHERE group_id = $1 AND date >= $2 AND date <= $3
            GROUP BY CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END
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

                UNION ALL

                -- Traspasos internos (Panel de Suspensión: liquidar ahorro contra deuda vía
                -- internal_transfers) reclasifican recaudación entre tipos sin crear ni
                -- destruir dinero: +amount al tipo destino, -amount al tipo origen. La multa
                -- cobrada dentro del traspaso (fine_amount) se resta del monto del tipo
                -- destino y se reporta aparte en total_fines, igual que voucher_allocations.
                SELECT
                    CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END as type,
                    COALESCE(SUM(amount - COALESCE(fine_amount, 0)), 0) as total_paid,
                    COALESCE(SUM(fine_amount), 0) as total_fines,
                    0 as payment_count
                FROM internal_transfers
                WHERE group_id = $1
                GROUP BY CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END

                UNION ALL

                SELECT
                    CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END as type,
                    -COALESCE(SUM(amount), 0) as total_paid,
                    0 as total_fines,
                    0 as payment_count
                FROM internal_transfers
                WHERE group_id = $1
                GROUP BY CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END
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

        // 1. Projected = (Total billed up to this month) - (Total collected before this month)
        // This makes unpaid amounts "roll forward" to the next month
        const billedToDateQuery = `
            WITH loan_data AS (
                SELECT
                    c.type,
                    c.amount as charge_amount,
                    c.interest_waived,
                    l.amount as loan_amount,
                    l.interest_rate,
                    l.term_months,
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
                WHERE c.group_id = $1 AND c.period <= $2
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

                -- Interés condonado (interest_waived): esa cuota ya no factura interés, solo
                -- capital -- no debe seguir apareciendo como "proyectado" para el socio.
                SELECT
                    'loan_interest' as type,
                    SUM(CASE WHEN interest_waived THEN 0 ELSE interest_per_month END) as total_billed
                FROM loan_data
                WHERE type = 'loan_payment'
            )
            -- Se agrupa por type al final porque puede haber DOS filas 'loan_interest'
            -- (una desde loan_payment históricos, otra desde cargos loan_interest nuevos
            -- que ya vienen con su propio type) -- sin este GROUP BY, el código que arma
            -- billedMap[row.type] = ... (más abajo) se queda solo con la última y pierde
            -- la otra silenciosamente.
            SELECT type, SUM(total_billed) as total_billed
            FROM combined
            GROUP BY type
        `;

        // Total collected BEFORE this month (so it's subtracted from billed_to_date)
        const collectedPriorQuery = `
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
                  AND v.date < $2
                  AND c.period <= $3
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
                    ), 0) as total_collected_prior
                FROM loan_splits
                GROUP BY CASE WHEN type = 'loan_payment' THEN 'loan_capital' ELSE type END

                UNION ALL

                SELECT
                    'loan_interest' as type,
                    COALESCE(SUM(
                        CASE WHEN (capital_per_month + interest_per_month) > 0 THEN
                            (va_amount - COALESCE(fine_amount, 0)) * interest_per_month / (capital_per_month + interest_per_month)
                        ELSE 0 END
                    ), 0) as total_collected_prior
                FROM loan_splits
                WHERE type = 'loan_payment'

                UNION ALL

                -- Traspasos internos con fecha anterior a este mes: mismo neteo +/- que en
                -- getGlobalCollections.
                SELECT
                    CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END as type,
                    COALESCE(SUM(amount), 0) as total_collected_prior
                FROM internal_transfers
                WHERE group_id = $1 AND date < $2
                GROUP BY CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END

                UNION ALL

                SELECT
                    CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END as type,
                    -COALESCE(SUM(amount), 0) as total_collected_prior
                FROM internal_transfers
                WHERE group_id = $1 AND date < $2
                GROUP BY CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END
            )
            SELECT type, SUM(total_collected_prior) as total_collected_prior
            FROM combined
            GROUP BY type
        `;

        // 2. Collected — based on VOUCHER DATE (what WAS actually collected in this month)
        // This matches getMonthlyCollections exactly: filter by v.date range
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

                UNION ALL

                SELECT
                    CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END as type,
                    COALESCE(SUM(amount - COALESCE(fine_amount, 0)), 0) as total_collected,
                    COALESCE(SUM(fine_amount), 0) as total_fines
                FROM internal_transfers
                WHERE group_id = $1 AND date >= $2 AND date <= $3
                GROUP BY CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END

                UNION ALL

                SELECT
                    CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END as type,
                    -COALESCE(SUM(amount), 0) as total_collected,
                    0 as total_fines
                FROM internal_transfers
                WHERE group_id = $1 AND date >= $2 AND date <= $3
                GROUP BY CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END
            )
            SELECT type, SUM(total_collected) as total_collected, SUM(total_fines) as total_fines
            FROM combined
            GROUP BY type
        `;

        // 3. Global Cash Flow up to end of this month
        // Inflows: Todos los pagos de vouchers, incluyendo adminFee (Gestión).
        // Antes se excluía adminFee porque se consideraba un gasto operativo que no
        // incrementa el capital del grupo; ahora el criterio cambia: la gestión cobrada
        // sí entra a caja y debe reflejarse en el Capital Disponible.
        // Traspasos internos (internal_transfers) también se suman completos -- esto
        // captura los adminFee saldados mediante la mecánica de liquidación de miembros
        // suspendidos (settleMemberSavings), que nunca generan un voucher sino solo
        // un traspaso de tipo adminFee.
        const globalCollectedQuery = `
            SELECT (
                (SELECT COALESCE(SUM(va.amount), 0)
                 FROM voucher_allocations va
                 JOIN vouchers v ON va.voucher_id = v.id
                 JOIN charges c ON va.charge_id = c.id
                 WHERE c.group_id = $1
                   AND v.date <= $2)
                + (SELECT COALESCE(SUM(amount), 0)
                     FROM internal_transfers
                   WHERE group_id = $1 AND date <= $2 AND to_type IS NOT NULL
                  )
                - (SELECT COALESCE(SUM(amount), 0)
                     FROM internal_transfers
                   WHERE group_id = $1 AND date <= $2 AND from_type IS NOT NULL
                  )
            ) as total_collected_all_time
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
                 AS movements_net
            FROM liquidity_movements
            WHERE group_id = $1 AND date <= $2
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

        // 5. Yearly breakdown — all collected per type for the YEAR of this month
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

                UNION ALL

                SELECT
                    CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END as type,
                    COALESCE(SUM(amount - COALESCE(fine_amount, 0)), 0) as total,
                    COALESCE(SUM(fine_amount), 0) as total_fines
                FROM internal_transfers
                WHERE group_id = $1 AND date >= $2 AND date <= $3
                GROUP BY CASE WHEN to_type = 'loan_payment' THEN 'loan_capital' ELSE to_type END

                UNION ALL

                SELECT
                    CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END as type,
                    -COALESCE(SUM(amount), 0) as total,
                    0 as total_fines
                FROM internal_transfers
                WHERE group_id = $1 AND date >= $2 AND date <= $3
                GROUP BY CASE WHEN from_type = 'loan_payment' THEN 'loan_capital' ELSE from_type END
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

        const [billedRes, priorRes, collectedRes, globalCollRes, globalDisbursedRes, monthlyDisbursedRes, globalRemainingRes, yearlyRes, yearlyBilledRes, totalInvestedRes, monthlyLiquidityRes, monthlyLiquidityPaymentsRes, globalMovementsRes, monthlyInterestSimulationRes, yearlyInterestSimulationRes] = await Promise.all([
            this.db.query(billedToDateQuery, [groupId, month]),
            this.db.query(collectedPriorQuery, [groupId, startDate, month]),
            this.db.query(collectedQuery, [groupId, startDate, endDate]),
            this.db.query(globalCollectedQuery, [groupId, endDate]),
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
            this.db.query(interestSimulationByTargetQuery, [groupId, yearStart, yearEnd])
        ]);

        const readSimulation = (rows: any[]) => rows.reduce((totals, row) => ({
            ...totals,
            [row.target]: Number(row.total || 0),
        }), { collected: 0, planned: 0 } as { collected: number; planned: number });
        const monthlyInterestSimulation = readSimulation(monthlyInterestSimulationRes.rows);
        const yearlyInterestSimulation = readSimulation(yearlyInterestSimulationRes.rows);

        // Build projected = billed_to_date - collected_prior (per type)
        const billedMap: Record<string, number> = {};
        for (const row of billedRes.rows) {
            billedMap[row.type] = Number(row.total_billed || 0);
        }
        const priorMap: Record<string, number> = {};
        for (const row of priorRes.rows) {
            priorMap[row.type] = Number(row.total_collected_prior || 0);
        }
        // Compute projected for each type that has been billed
        const allTypes = new Set([...Object.keys(billedMap), ...Object.keys(priorMap)]);
        const projected = Array.from(allTypes).map(type => ({
            type,
            total_projected: String(Math.max(0, (billedMap[type] || 0) - (priorMap[type] || 0)))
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
        // Efectivo físico en caja = recaudado − prestado − invertido en actividades + neto de
        // movimientos no oficiales (in/out del modal de Reportes). Es el "capital disponible"
        // real para prestar o invertir hoy (no incluye lo que aún deben los socios).
        const physicalCash = Math.max(0, totalCollectedAllTime - totalDisbursedAllTime - totalInvested + movementsNet);
        // Patrimonio total = efectivo + saldo pendiente de préstamos (dinero que retornará).
        const availableLiquidity = physicalCash + remainingBalance;

        return {
            projected,
            collected,
            global: {
                availableLiquidity,
                physicalCash,
                totalCollectedAllTime,
                totalDisbursedAllTime,
                totalInvested,
                monthlyDisbursed,
                remainingBalance,
                monthlyLiquidityNet,
            },
            yearlyBreakdown: yearlyRes.rows,
            yearlyBilled: yearlyBilledRes.rows,
            interestSimulation: { monthly: monthlyInterestSimulation, yearly: yearlyInterestSimulation },
        };
    }

    async getInterestDistribution(groupId: string, year: number) {
        const yearStart = new Date(year, 0, 1);
        const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);

        // 1. Get all group members with full name
        const membersQuery = `
            SELECT u.id,
                   TRIM(CONCAT(u.first_name, ' ', COALESCE(u.middle_name, ''), ' ', u.second_name, ' ', COALESCE(u.second_last_name, ''))) as full_name
            FROM group_members gm
            JOIN users u ON gm.user_id = u.id
            WHERE gm.group_id = $1 AND u.is_active = true
            ORDER BY u.first_name, u.second_name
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
                -- (fine_amount) -- esa parte no es interés generado, es una penalización
                -- (ver el mismo criterio en getMonthlyMetrics/getGlobalCollections). Solo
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

        // Manual simulation adjustments are group-level rather than member-level.
        // They change the fund being projected, never vouchers, charges, or cash.
        const simulationQuery = `
            SELECT target, COALESCE(SUM(amount), 0) AS total
            FROM interest_simulation_adjustments
            WHERE group_id = $1 AND effective_date >= $2 AND effective_date <= $3
            GROUP BY target
        `;

        const [membersRes, interestRes, pendingRes, ahorroRes, simulationRes] = await Promise.all([
            this.db.query(membersQuery, [groupId]),
            this.db.query(interestQuery, [groupId, yearStart, yearEnd]),
            this.db.query(pendingInterestQuery, [groupId]),
            this.db.query(ahorroQuery, [groupId]),
            this.db.query(simulationQuery, [groupId, yearStart, yearEnd])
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

        // Dos apartados independientes del mismo reglamento (Art. 21-26):
        // - "current": reparto real con el dinero YA cobrado este año (lo que el reglamento
        //   manda repartir hoy).
        // - "future": proyección de cómo quedaría el reparto si los préstamos activos terminan
        //   de pagarse (generado + pendiente). Puramente informativo -- no es dinero real todavía.
        // Cada apartado tiene su propio baseShare/umbral/bono porque el total sobre el que se
        // divide es distinto en cada caso; un socio puede calificar en uno y no en el otro.
        const buildDistribution = (includePending: boolean) => {
            const totalInterest = includePending ? totalInterestCollected + totalInterestPending : totalInterestCollected;
            // Art. 21: Base share = Total interest / Active members
            const baseShare = totalMembers > 0 ? totalInterest / totalMembers : 0;
            // Art. 22: Threshold = 65% of base share
            const threshold = baseShare * 0.65;
            // Art. 23: 10% of base share
            const bonus = baseShare * 0.10;

            const distribution = members.map((m: any) => {
                const generated = interestMap[m.id] || 0;
                const pending = pendingMap[m.id] || 0;
                const qualifyingAmount = includePending ? generated + pending : generated;
                const reachesThreshold = qualifyingAmount >= threshold;
                return {
                    userId: m.id,
                    fullName: m.full_name,
                    interestGenerated: generated,
                    interestPending: pending,
                    // Ahorro no depende de includePending -- es el acumulado actual de cuotas
                    // pagadas, no algo que se "genera" a lo largo del año como el interés.
                    ahorro: ahorroMap[m.id] || 0,
                    qualifyingAmount,
                    reachesThreshold,
                    // Placeholder for final payout
                    payout: 0,
                };
            });

            // Art. 23 + 24: Calculate payouts
            let nonQualifiersPool = 0;
            const qualifyingMembers: typeof distribution = [];

            for (const m of distribution) {
                if (!m.reachesThreshold) {
                    // Art. 23: Gets their qualifying interest + 10% bonus
                    m.payout = m.qualifyingAmount + bonus;
                    nonQualifiersPool += m.payout;
                } else {
                    qualifyingMembers.push(m);
                }
            }

            // Art. 24 + 25: Remaining interest split EQUALLY among qualifiers.
            // Clamp at 0: si el bono del 10% a los no-calificadores supera el interés total,
            // no hay remanente que repartir -- nunca debe resultar en un payout negativo.
            if (qualifyingMembers.length > 0) {
                const remainingPool = Math.max(0, totalInterest - nonQualifiersPool);
                const payoutPerQualifier = Math.floor((remainingPool / qualifyingMembers.length) * 100) / 100;

                let totalDistributedToQualifiers = 0;
                for (let i = 0; i < qualifyingMembers.length; i++) {
                    const m = qualifyingMembers[i];
                    if (i === qualifyingMembers.length - 1) {
                        // Last qualifier gets the remainder to handle rounding exactly
                        m.payout = Math.round((remainingPool - totalDistributedToQualifiers) * 100) / 100;
                    } else {
                        m.payout = payoutPerQualifier;
                        totalDistributedToQualifiers += m.payout;
                    }
                }
            }

            return {
                totalInterest: Math.round(totalInterest * 100) / 100,
                baseShare: Math.round(baseShare * 100) / 100,
                threshold: Math.round(threshold * 100) / 100,
                bonus: Math.round(bonus * 100) / 100,
                distribution: distribution
                    .sort((a, b) => b.qualifyingAmount - a.qualifyingAmount)
                    .map(({ qualifyingAmount, ...rest }) => ({
                        ...rest,
                        payout: Math.round(rest.payout * 100) / 100,
                        interestGenerated: Math.round(rest.interestGenerated * 100) / 100,
                        interestPending: Math.round(rest.interestPending * 100) / 100,
                        ahorro: Math.round(rest.ahorro * 100) / 100,
                    })),
            };
        };

        return {
            year,
            // The report is computed live. Including this timestamp lets the UI clearly
            // distinguish a consultation from an executed year-end distribution.
            asOf: new Date().toISOString(),
            totalMembers,
            totalInterestCollected: Math.round(totalInterestCollected * 100) / 100,
            totalInterestPending: Math.round(totalInterestPending * 100) / 100,
            totalAhorro: Math.round(totalAhorro * 100) / 100,
            simulation: {
                collected: Math.round(simulation.collected * 100) / 100,
                planned: Math.round(simulation.planned * 100) / 100,
            },
            current: buildDistribution(false),
            future: buildDistribution(true),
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
        return result.rows;
    }
}
