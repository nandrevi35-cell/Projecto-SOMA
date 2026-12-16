// Efectivo de la caja de un grupo: una sola fórmula para LoansService.getLiquidity (dinero
// disponible para prestar) y para el Fondo SOMA de las bolsas de capital (efectivo − Σ bolsas
// libres). Misma lógica que getMonthlyMetrics.physicalCash en charges-reports.service.ts.

import { adminFeeAdvancesTotal } from './admin-fee-advances';
import { somaFinesOut } from './soma-fines';

export interface Queryable {
    query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

/** Filas de una consulta con su forma declarada (pg las devuelve sin tipo). */
export const rowsOf = <T>(res: { rows: unknown[] }): T[] => res.rows as T[];

export interface GroupCash {
    totalCollected: number;
    totalLent: number;
    totalInvested: number;
    movementsNet: number;
    closeoutPayouts: number;
    withdrawalsDelivered: number;
    externalSales: number;
    /**
     * Gestión liquidada a la administración que el socio todavía debe (docs/pago-de-gestion.md):
     * salió de su ahorro o del grupo y vuelve a la caja cuando la paga.
     */
    adminFeeAdvances: number;
    /** Multas cobradas que pasaron al Fondo SOMA (docs/multas-al-fondo-soma.md); 0 sin la opción. */
    somaFines: number;
    /** Sin acotar a 0: puede ser negativo si se prestó más de lo que había. */
    cash: number;
}

const UNDEFINED_TABLE = '42P01';

/**
 * Suma de tablas del ahorro extra (migración 1788900000000). Si el código se despliega antes
 * de aplicar la migración (se aplica a mano después del deploy), la tabla aún no existe: se
 * cuenta 0 en vez de romper la liquidez de todos los grupos. Solo para consultas fuera de una
 * transacción (un error dentro de una la aborta).
 */
export async function sumIfTableExists(q: Queryable, sql: string, params: unknown[], column: string): Promise<number> {
    try {
        const res = await q.query(sql, params);
        return Number(rowsOf<Record<string, unknown>>(res)[0]?.[column] || 0);
    } catch (error) {
        if ((error as { code?: string })?.code === UNDEFINED_TABLE) return 0;
        throw error;
    }
}

export const WITHDRAWALS_DELIVERED_SQL = `
    SELECT COALESCE(SUM(amount), 0) AS withdrawals_delivered
    FROM extra_savings_withdrawal_deliveries
    WHERE group_id = $1 AND ($2::timestamptz IS NULL OR delivered_at <= $2)
`;

export const EXTERNAL_SALES_SQL = `
    SELECT COALESCE(SUM(amount), 0) AS external_sales
    FROM extra_activity_sales
    WHERE group_id = $1 AND reversed_at IS NULL AND ($2::timestamptz IS NULL OR sold_at <= $2)
`;

/** Entregas de retiro de ahorro extra y ventas externas de actividades hasta `until` (o todas). */
export async function capitalCashFlows(q: Queryable, groupId: string, until: Date | string | null = null) {
    const [withdrawalsDelivered, externalSales] = await Promise.all([
        sumIfTableExists(q, WITHDRAWALS_DELIVERED_SQL, [groupId, until], 'withdrawals_delivered'),
        sumIfTableExists(q, EXTERNAL_SALES_SQL, [groupId, until], 'external_sales'),
    ]);
    return { withdrawalsDelivered, externalSales };
}

export async function loadGroupCash(q: Queryable, groupId: string): Promise<GroupCash> {
    // Recaudado = comprobantes (sin gestión) + neto de traspasos internos (Panel de Suspensión)
    // con el mismo filtro de gestión: un traspaso HACIA adminFee no cuenta, uno DESDE ahorro sí
    // resta; así la liquidez baja cuando el ahorro paga gestión y no cambia cuando paga otra
    // deuda que sí cuenta.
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
    const investedQuery = `
        SELECT COALESCE(SUM(investment_cost), 0) as total_invested
        FROM extra_activities
        WHERE group_id = $1
    `;
    // Movimientos no oficiales (modal de Movimientos en Reportes): in suma, out reserva, lo
    // recuperado de un out (paid_amount) vuelve a caja -- salvo lo pagado con el ahorro de un
    // socio (savings_user_id): ahí no entra efectivo, se descuenta de su entrega del cierre.
    const movementsQuery = `
        SELECT COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE 0 END), 0)
             - COALESCE(SUM(CASE WHEN type = 'out' THEN amount ELSE 0 END), 0)
             + COALESCE(SUM(CASE WHEN type = 'out' THEN paid_amount ELSE 0 END), 0)
             - COALESCE((SELECT SUM(p.amount) FROM liquidity_movement_payments p
                          JOIN liquidity_movements pm ON pm.id = p.movement_id
                         WHERE pm.group_id = $1 AND p.savings_user_id IS NOT NULL), 0)
             AS movements_net
        FROM liquidity_movements
        WHERE group_id = $1
    `;
    const closeoutPayoutsQuery = `
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM annual_closeout_payouts
        WHERE group_id = $1 AND reversed_at IS NULL
    `;

    const [chargesRes, loansRes, investedRes, movementsRes, payoutsRes, flows] = await Promise.all([
        q.query(chargesQuery, [groupId]),
        q.query(loansQuery, [groupId]),
        q.query(investedQuery, [groupId]),
        q.query(movementsQuery, [groupId]),
        q.query(closeoutPayoutsQuery, [groupId]),
        capitalCashFlows(q, groupId),
    ]);
    const adminFeeAdvances = await adminFeeAdvancesTotal(q, groupId);
    const somaFines = (await somaFinesOut(q, groupId)).allTime;

    const first = (res: { rows: unknown[] }) => rowsOf<Record<string, string | number | null>>(res)[0] ?? {};
    const totalCollected = Number(first(chargesRes).total_collected || 0);
    const totalLent = Number(first(loansRes).total_lent || 0);
    const totalInvested = Number(first(investedRes).total_invested || 0);
    const movementsNet = Number(first(movementsRes).movements_net || 0);
    const closeoutPayouts = Number(first(payoutsRes).total || 0);
    const cash = totalCollected - totalLent - totalInvested + movementsNet - closeoutPayouts
        - flows.withdrawalsDelivered + flows.externalSales - adminFeeAdvances - somaFines;
    return { totalCollected, totalLent, totalInvested, movementsNet, closeoutPayouts, ...flows, adminFeeAdvances, somaFines, cash };
}
