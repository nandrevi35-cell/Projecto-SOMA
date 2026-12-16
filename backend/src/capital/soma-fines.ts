// Multas al Fondo SOMA (docs/multas-al-fondo-soma.md): opción por grupo
// (`modules_config.finesToSomaFund.enabled`). Encendida, TODA multa cobrada en el grupo —la que
// viene dentro de un pago (`fine_amount` de cada asignación o traspaso) y los cargos de multa
// congelada (`type = 'fine'`)— sale de la caja del grupo el mismo día en que se cobró y pasa al
// Fondo SOMA, que se ve en la gestión personal del administrador. Nada se guarda: se recalcula del
// libro, así que encenderla cuenta todas las multas del ciclo y apagarla las devuelve a la caja.
//
// Restan este monto todos los lectores de la caja: `loadGroupCash` (liquidez, Fondo SOMA de las
// bolsas, cierre), `getMonthlyMetrics.physicalCash` y su mensual (tarjeta "Capital disponible"),
// el estado de cuenta de la caja y el capital de grupos de la gestión personal.

import { Queryable, rowsOf } from './group-cash';
import { fullNameSql } from '../common/member-name';

export const SOMA_FINES_KEY = 'finesToSomaFund';

export interface SomaFinesConfig {
    enabled: boolean;
}

export function somaFinesConfig(modulesConfig: unknown): SomaFinesConfig {
    const raw = (modulesConfig as Record<string, unknown> | null | undefined)?.[SOMA_FINES_KEY] as { enabled?: unknown } | undefined;
    return { enabled: raw?.enabled === true };
}

/**
 * Cada multa cobrada del grupo, con la fecha en que entró (la del comprobante o la del traspaso),
 * cortada igual que el resto de la tarjeta del Resumen. Un cargo de multa congelada es multa
 * entera; en cualquier otro cargo solo su `fine_amount`.
 */
export const SOMA_FINES_ROWS_SQL = `
    SELECT f.id, f.at, f.user_id, f.amount, f.charge_type, f.via, f.ref_id FROM (
        SELECT 'v:' || va.id AS id, v.date AS at, c.user_id,
               CASE WHEN c.type = 'fine' THEN va.amount ELSE COALESCE(va.fine_amount, 0) END AS amount,
               c.type AS charge_type, 'payment' AS via, va.voucher_id::text AS ref_id
        FROM voucher_allocations va
        JOIN vouchers v ON v.id = va.voucher_id
        JOIN charges c ON c.id = va.charge_id
        WHERE c.group_id = $1
        UNION ALL
        SELECT 't:' || it.id, it.date, it.to_user_id,
               CASE WHEN it.to_type = 'fine' THEN it.amount ELSE COALESCE(it.fine_amount, 0) END,
               it.to_type, 'savings', COALESCE(it.action_id::text, it.id::text)
        FROM internal_transfers it
        WHERE it.group_id = $1
    ) f
    WHERE f.amount > 0
`;

async function isEnabled(q: Queryable, groupId: string): Promise<boolean> {
    const res = await q.query('SELECT modules_config FROM savings_groups WHERE id = $1', [groupId]);
    return somaFinesConfig(rowsOf<{ modules_config: unknown }>(res)[0]?.modules_config).enabled;
}

/**
 * Multas que salieron de la caja hacia el Fondo SOMA hasta `until` (todas si es null) y, si se
 * da `from`, las del rango [from, until]. 0 si el grupo no tiene la opción.
 */
export async function somaFinesOut(
    q: Queryable, groupId: string, until: Date | string | null = null, from: Date | string | null = null,
): Promise<{ allTime: number; inRange: number }> {
    if (!(await isEnabled(q, groupId))) return { allTime: 0, inRange: 0 };
    const res = await q.query(
        `SELECT COALESCE(SUM(amount) FILTER (WHERE $2::timestamp IS NULL OR at <= $2::timestamp), 0) AS all_time,
                COALESCE(SUM(amount) FILTER (WHERE $3::timestamp IS NOT NULL AND at >= $3::timestamp
                                               AND ($2::timestamp IS NULL OR at <= $2::timestamp)), 0) AS in_range
           FROM (${SOMA_FINES_ROWS_SQL}) s`,
        [groupId, until, from],
    );
    const row = rowsOf<{ all_time: string; in_range: string }>(res)[0];
    return { allTime: Number(row?.all_time || 0), inRange: Number(row?.in_range || 0) };
}

export interface SomaFineRow {
    id: string;
    userId: string | null;
    /** Nombre completo del socio («Apellidos - Nombres»), con mayúsculas normalizadas. */
    memberName: string | null;
    /** `payment`: vino en el comprobante `refId`; `savings`: se pagó con su ahorro (acción `refId`). */
    via: 'payment' | 'savings';
    refId: string;
    amount: number;
    month: string;
    day: string;
    at: string;
}

/** Multas del grupo entre `from` y `to` (estado de cuenta), [] si el grupo no tiene la opción. */
export async function listSomaFines(q: Queryable, groupId: string, from: string, to: string): Promise<SomaFineRow[]> {
    if (!(await isEnabled(q, groupId))) return [];
    const res = await q.query(
        `SELECT s.id, s.user_id, s.amount, s.via, s.ref_id, INITCAP(LOWER(${fullNameSql('u')})) AS member_name,
                to_char(s.at, 'YYYY-MM') AS month, to_char(s.at, 'YYYY-MM-DD') AS day,
                to_char(s.at, 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS at
           FROM (${SOMA_FINES_ROWS_SQL}) s
           LEFT JOIN users u ON u.id = s.user_id
          WHERE s.at >= $2::timestamp AND s.at <= $3::timestamp
          ORDER BY s.at, s.id`,
        [groupId, from, to],
    );
    return rowsOf<{ id: string; user_id: string | null; amount: string; via: 'payment' | 'savings'; ref_id: string; member_name: string | null; month: string; day: string; at: string }>(res)
        .map((r) => ({ id: r.id, userId: r.user_id, memberName: r.member_name, via: r.via, refId: r.ref_id, amount: Number(r.amount), month: r.month, day: r.day, at: r.at }));
}

export interface SomaFineMovement {
    id: string;
    day: string;
    at: string;
    amount: number;
    memberName: string | null;
    /** Tipo del cargo que cargaba la multa (`fine` = multa congelada). */
    chargeType: string;
    /** `payment` = vino en un comprobante; `savings` = se pagó con el ahorro del socio. */
    via: 'payment' | 'savings';
}

/** Cada multa del grupo con el nombre completo del socio (Fondos de SOMA en gestión personal). */
export async function listSomaFineMovements(q: Queryable, groupId: string): Promise<SomaFineMovement[]> {
    if (!(await isEnabled(q, groupId))) return [];
    const res = await q.query(
        `SELECT s.id, s.amount, s.charge_type, s.via, INITCAP(LOWER(${fullNameSql('u')})) AS member_name,
                to_char(s.at, 'YYYY-MM-DD') AS day, to_char(s.at, 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS at
           FROM (${SOMA_FINES_ROWS_SQL}) s
           LEFT JOIN users u ON u.id = s.user_id
          ORDER BY s.at, s.id`,
        [groupId],
    );
    return rowsOf<{ id: string; amount: string; charge_type: string; via: 'payment' | 'savings'; member_name: string | null; day: string; at: string }>(res)
        .map((r) => ({ id: r.id, day: r.day, at: r.at, amount: Number(r.amount), memberName: r.member_name, chargeType: r.charge_type, via: r.via }));
}
