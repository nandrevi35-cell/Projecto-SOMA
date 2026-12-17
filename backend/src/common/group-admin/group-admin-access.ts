import type { GroupEntity, GroupRef } from './group-admin.decorator';

/** Lo mínimo de `DatabaseService` que hace falta (los tests pasan un doble). */
export interface Queryable {
    query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** De cada id a su grupo. Recibe `$1 uuid[]` y devuelve `(id, group_id)`. */
export const ENTITY_GROUP_SQL: Record<GroupEntity, string> = {
    charge: 'SELECT id, group_id FROM charges WHERE id = ANY($1::uuid[])',
    voucher: 'SELECT id, group_id FROM vouchers WHERE id = ANY($1::uuid[])',
    loan: 'SELECT id, group_id FROM loans WHERE id = ANY($1::uuid[])',
    loanRequest: 'SELECT id, group_id FROM loan_requests WHERE id = ANY($1::uuid[])',
    activity: 'SELECT id, group_id FROM extra_activities WHERE id = ANY($1::uuid[])',
    activitySale: 'SELECT id, group_id FROM extra_activity_sales WHERE id = ANY($1::uuid[])',
    liquidityMovement: 'SELECT id, group_id FROM liquidity_movements WHERE id = ANY($1::uuid[])',
    liquiditySavingsPayment: `SELECT p.id, m.group_id FROM liquidity_movement_payments p
        JOIN liquidity_movements m ON m.id = p.movement_id WHERE p.id = ANY($1::uuid[])`,
    memberAction: 'SELECT id, group_id FROM member_action_log WHERE id = ANY($1::uuid[])',
    intake: 'SELECT intake_id AS id, matched_group_id AS group_id FROM shadow_voucher_decisions WHERE intake_id = ANY($1::uuid[])',
    withdrawal: 'SELECT id, group_id FROM extra_savings_withdrawals WHERE id = ANY($1::uuid[])',
};

export interface RequestParts {
    params?: Record<string, unknown>;
    body?: unknown;
    query?: Record<string, unknown>;
}

function rawValue(request: RequestParts, ref: GroupRef): unknown {
    const source = ref.from === 'param' ? request.params : ref.from === 'query' ? request.query : request.body;
    if (!source || typeof source !== 'object') return undefined;
    return (source as Record<string, unknown>)[ref.key];
}

/** Los valores (ids o slugs) que nombra una referencia; `null` = la referencia es inválida. */
export function refValues(request: RequestParts, ref: GroupRef): string[] | null {
    const value = rawValue(request, ref);
    if (value === undefined || value === null || value === '') return ref.optional ? [] : null;
    const list = ref.many ? value : [value];
    if (!Array.isArray(list) || list.length === 0) return ref.optional ? [] : null;
    const out: string[] = [];
    for (const item of list) {
        const v = ref.field ? (item && typeof item === 'object' ? (item as Record<string, unknown>)[ref.field] : undefined) : item;
        if (typeof v !== 'string' || v === '') return null;
        out.push(v);
    }
    return out;
}

/**
 * El único grupo que toca la petición, o `null` si alguna referencia falta, no existe o
 * apunta a otro grupo. Nunca adivina: un id desconocido cierra la puerta.
 */
export async function resolveRequestGroup(db: Queryable, request: RequestParts, refs: GroupRef[]): Promise<string | null> {
    const groups = new Set<string>();
    for (const ref of refs) {
        const values = refValues(request, ref);
        if (values === null) return null;
        if (values.length === 0) continue;
        if (ref.kind === 'group') {
            for (const value of values) {
                const res = await db.query(
                    UUID.test(value)
                        ? 'SELECT id FROM savings_groups WHERE id = $1::uuid'
                        : 'SELECT id FROM savings_groups WHERE slug = $1',
                    [value],
                );
                const rows = res.rows as Array<{ id: string }>;
                if (rows.length !== 1) return null;
                groups.add(String(rows[0].id));
            }
            continue;
        }
        const ids = [...new Set(values)];
        if (!ids.every((id) => UUID.test(id))) return null;
        const res = await db.query(ENTITY_GROUP_SQL[ref.kind], [ids]);
        const rows = res.rows as Array<{ group_id: string | null }>;
        if (rows.length !== ids.length) return null;
        for (const row of rows) {
            if (!row.group_id) return null;
            groups.add(String(row.group_id));
        }
    }
    return groups.size === 1 ? [...groups][0] : null;
}

/**
 * ¿`userId` administra hoy ese grupo? Socio activo, marcado como Admin, y una persona de
 * verdad: ni SOMA ni una cuenta adicional (no tienen acceso propio).
 */
export async function isActiveGroupAdmin(db: Queryable, groupId: string, userId: string): Promise<boolean> {
    if (!UUID.test(userId)) return false;
    const res = await db.query(
        `SELECT 1 FROM group_members gm
           JOIN users u ON u.id = gm.user_id
          WHERE gm.group_id = $1 AND gm.user_id = $2
            AND gm.is_group_admin = true
            AND COALESCE(gm.status, 'active') = 'active'
            AND COALESCE((to_jsonb(u) ->> 'is_soma')::boolean, false) = false
            AND (to_jsonb(u) ->> 'account_owner_id') IS NULL`,
        [groupId, userId],
    );
    return res.rows.length > 0;
}
