// Anticipos y liquidaciones del pago de la gestión al administrador (docs/pago-de-gestion.md),
// leídos por la caja (loadGroupCash), las bolsas de capital, el Resumen, el estado de cuenta,
// el cierre anual y la suspensión. La vista `admin_fee_advances` dice cuánto de cada gestión
// liquidada sigue sin pagar y de dónde salió (ahorro de cuota, de agasajo o el grupo).
//
// Las tablas llegan con la migración 1789230000000, que se aplica a mano DESPUÉS del deploy.
// Mientras no existan, todo cuenta 0. Se comprueba con to_regclass (nunca con un error
// capturado): estas funciones corren dentro de transacciones y un error las abortaría.
import type { Queryable } from './group-cash';

const rowsOf = <T>(res: { rows: unknown[] }): T[] => res.rows as T[];

let ready = false;

/** ¿Ya existen las tablas del pago de gestión? Una vez que sí, no se vuelve a preguntar. */
export async function adminFeePayoutsReady(q: Queryable): Promise<boolean> {
    if (ready) return true;
    const res = await q.query(`SELECT to_regclass('public.admin_fee_advances') IS NOT NULL AS ok`);
    ready = rowsOf<{ ok: boolean }>(res)[0]?.ok === true;
    return ready;
}

/** Solo para pruebas: vuelve a preguntar si existen las tablas. */
export function resetAdminFeePayoutsReady(): void {
    ready = false;
}

export interface MemberAdvance {
    /** Tomado del ahorro de cuota y aún no devuelto. */
    fee: number;
    /** Tomado del ahorro de agasajo y aún no devuelto. */
    agasajo: number;
    /** Puesto por el grupo y aún no devuelto. */
    fund: number;
}

/** Anticipos abiertos por socio (en dólares). */
export async function adminFeeAdvancesByUser(q: Queryable, groupId: string): Promise<Map<string, MemberAdvance>> {
    const out = new Map<string, MemberAdvance>();
    if (!(await adminFeePayoutsReady(q))) return out;
    const res = await q.query(
        `SELECT user_id, SUM(fee_out)::text AS fee, SUM(agasajo_out)::text AS agasajo, SUM(fund_out)::text AS fund
           FROM admin_fee_advances WHERE group_id = $1 GROUP BY user_id`,
        [groupId],
    );
    for (const row of rowsOf<{ user_id: string; fee: string; agasajo: string; fund: string }>(res)) {
        out.set(row.user_id, { fee: Number(row.fee || 0), agasajo: Number(row.agasajo || 0), fund: Number(row.fund || 0) });
    }
    return out;
}

/** Total de anticipos abiertos del grupo: dinero que ya salió hacia la administración y aún no volvió. */
export async function adminFeeAdvancesTotal(q: Queryable, groupId: string): Promise<number> {
    if (!(await adminFeePayoutsReady(q))) return 0;
    const res = await q.query(`SELECT COALESCE(SUM(deficit), 0)::text AS total FROM admin_fee_advances WHERE group_id = $1`, [groupId]);
    return Number(rowsOf<{ total: string }>(res)[0]?.total || 0);
}

/**
 * Lo que salió de la caja hacia la administración (liquidaciones menos reversiones) hasta `until`
 * y, si se pasa `from`, solo en ese tramo. Mismo corte por fecha que las entregas del cierre.
 */
export async function adminFeePayoutsOut(q: Queryable, groupId: string, until: Date | string, from: Date | string | null = null): Promise<{ allTime: number; inRange: number }> {
    if (!(await adminFeePayoutsReady(q))) return { allTime: 0, inRange: 0 };
    const res = await q.query(
        `SELECT COALESCE(SUM(total) FILTER (WHERE created_at <= $2::timestamptz), 0)
                  - COALESCE(SUM(total) FILTER (WHERE reversed_at <= $2::timestamptz), 0) AS all_time,
                COALESCE(SUM(total) FILTER (WHERE $3::timestamptz IS NOT NULL AND created_at >= $3::timestamptz AND created_at <= $2::timestamptz), 0)
                  - COALESCE(SUM(total) FILTER (WHERE $3::timestamptz IS NOT NULL AND reversed_at >= $3::timestamptz AND reversed_at <= $2::timestamptz), 0) AS in_range
           FROM admin_fee_payouts WHERE group_id = $1`,
        [groupId, until, from],
    );
    const row = rowsOf<{ all_time: string; in_range: string }>(res)[0];
    return { allTime: Number(row?.all_time || 0), inRange: Number(row?.in_range || 0) };
}
