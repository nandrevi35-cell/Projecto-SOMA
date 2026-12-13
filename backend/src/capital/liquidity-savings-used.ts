// Ahorro de cuota que un socio ya usó para pagar egresos no oficiales (Detalle de Capital →
// «Con su ahorro», docs/pago-de-egreso-con-ahorro.md). Ese dinero sigue en la caja (nunca salió:
// el egreso ya lo había reservado), pero ya no se le devuelve en el cierre. Lo leen el cierre
// anual, la suspensión, el pago de gestión y el propio pago con ahorro, para no usar dos veces el
// mismo ahorro.
import type { Queryable } from './group-cash';

/** Ahorro de cuota usado por cada socio del grupo para pagar egresos, en dólares. */
export async function liquiditySavingsUsedByUser(q: Queryable, groupId: string): Promise<Map<string, number>> {
    const res = await q.query(
        `SELECT p.savings_user_id AS user_id, SUM(p.amount)::text AS used
           FROM liquidity_movement_payments p
           JOIN liquidity_movements m ON m.id = p.movement_id
          WHERE m.group_id = $1 AND p.savings_user_id IS NOT NULL
          GROUP BY p.savings_user_id`,
        [groupId],
    );
    const out = new Map<string, number>();
    for (const row of res.rows as { user_id: string; used: string }[]) out.set(row.user_id, Number(row.used || 0));
    return out;
}
