/**
 * A quién le llega un aviso de WhatsApp sobre un socio: UNA sola regla para todos los avisos
 * (recordatorios, bienvenida, préstamo, cierre, meses con atraso, ahorro extra…), igual que
 * los recordatorios diarios. Ver docs/whatsapp-messages.md → «A quién le llega cada aviso».
 *
 * - `own`: al teléfono del socio, saludándolo por su nombre.
 * - `head`: a su jefe de familia («Hola, Ana. Te escribimos por Eva.»).
 * - `notification_mode`: own (solo él), head_only (solo el jefe), both (los dos).
 * - SOMA no tiene teléfono: siempre a su responsable.
 * - Si el jefe y el socio comparten el número, sale UN mensaje (antes, con head_only, no salía
 *   ninguno: la rama propia lo excluía por head_only y la del jefe por tener el mismo número).
 *
 * Los códigos de acceso y recuperación NO usan esto: van siempre al teléfono propio.
 */
import { greetingNameSql } from '../common/member-name';

export { noticeGreeting } from './message-catalog';

export type NoticeRoute = 'own' | 'head';

/** Un mismo teléfono escrito 0991234567 o +593 99 123 4567. */
export const phoneKey = (phone: string | null | undefined): string =>
    String(phone || '').replace(/\D/g, '').replace(/^0(?=9)/, '593');

export function noticeRoutes(input: {
    mode: string | null | undefined;
    own: string | null | undefined;
    head: string | null | undefined;
    isSoma?: boolean;
}): NoticeRoute[] {
    const own = phoneKey(input.own);
    const head = phoneKey(input.head);
    if (input.isSoma) return head ? ['head'] : [];
    const mode = input.mode || 'own';
    const toOwn = !!own && (mode !== 'head_only' || !head);
    const toHead = !!head && (mode === 'head_only' || mode === 'both') && (head !== own || !toOwn);
    return [...(toOwn ? ['own' as const] : []), ...(toHead ? ['head' as const] : [])];
}

export interface NoticeRecipient {
    /** Socio del que trata el aviso. */
    userId: string;
    memberFirstName: string;
    isSoma: boolean;
    route: NoticeRoute;
    phone: string;
    phoneKey: string;
    /** Quien lee el mensaje: el socio (own) o su jefe/responsable (head). */
    recipientUserId: string;
    recipientFirstName: string;
}

export interface ContactRow {
    user_id: string;
    first_name: string | null;
    is_soma: boolean | null;
    telefono: string | null;
    notification_mode: string | null;
    head_id: string | null;
    head_first_name: string | null;
    head_telefono: string | null;
}

/** Destinatarios de un socio a partir de su fila de contacto (puro). */
export function recipientsFromRow(row: ContactRow): NoticeRecipient[] {
    const memberFirstName = (row.first_name || '').trim() || 'socio';
    const isSoma = row.is_soma === true;
    return noticeRoutes({ mode: row.notification_mode, own: row.telefono, head: row.head_telefono, isSoma })
        .map((route) => {
            const phone = String((route === 'own' ? row.telefono : row.head_telefono) || '').trim();
            return {
                userId: row.user_id,
                memberFirstName,
                isSoma,
                route,
                phone,
                phoneKey: phoneKey(phone),
                recipientUserId: route === 'own' ? row.user_id : String(row.head_id),
                recipientFirstName: route === 'own' ? memberFirstName : (row.head_first_name || '').trim() || 'socio',
            };
        });
}

/** Los campos de saludo que reciben los constructores de mensajes para un destinatario. */
export const greetingFields = (r: NoticeRecipient): { firstName: string; recipientName: string | null; isSoma: boolean } => ({
    firstName: r.memberFirstName,
    recipientName: r.route === 'head' ? r.recipientFirstName : null,
    isSoma: r.isSoma,
});

interface Queryable {
    query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

/**
 * Destinatarios de cada socio del grupo (o solo de `userIds`). El jefe puede no ser socio del
 * grupo (responsable de SOMA): se lee de `users`, no de los socios.
 */
export async function loadNoticeRecipients(db: Queryable, groupId: string, userIds?: string[]): Promise<Map<string, NoticeRecipient[]>> {
    const params: unknown[] = [groupId];
    if (userIds) params.push(userIds);
    const res = await db.query(
        `SELECT gm.user_id, ${greetingNameSql('u')} AS first_name, u.is_soma, u.telefono, gm.notification_mode,
                h.id AS head_id, ${greetingNameSql('h')} AS head_first_name, h.telefono AS head_telefono
           FROM group_members gm
           JOIN users u ON u.id = gm.user_id
           LEFT JOIN users h ON h.id = gm.family_head_id
          WHERE gm.group_id = $1 ${userIds ? 'AND gm.user_id = ANY($2::uuid[])' : ''}`,
        params,
    );
    const out = new Map<string, NoticeRecipient[]>();
    for (const row of res.rows as ContactRow[]) out.set(row.user_id, recipientsFromRow(row));
    return out;
}

/** Destinatarios de un socio (vacío si no es socio del grupo o no hay teléfono). */
export async function noticeRecipientsFor(db: Queryable, groupId: string | null | undefined, userId: string): Promise<NoticeRecipient[]> {
    if (!groupId) return [];
    return (await loadNoticeRecipients(db, groupId, [userId])).get(userId) ?? [];
}

/** Quién lee un mensaje ya enviado a `phone` (para corregirlo saludando a la misma persona). */
export function readerForPhone(recipients: NoticeRecipient[], phone: string | null | undefined): { recipientName: string | null; isSoma: boolean } {
    const match = recipients.find((r) => r.phoneKey === phoneKey(phone));
    return match ? { recipientName: greetingFields(match).recipientName, isSoma: match.isSoma } : { recipientName: null, isSoma: false };
}

/**
 * Agrupa avisos por teléfono, para mandar UNO a quien responde por varias personas (un jefe
 * con sus dependientes, o con SOMA). Conserva el orden: primero lo del propio dueño del número.
 */
export function groupByPhone<T extends { reader: NoticeRecipient }>(items: T[]): Array<{ phone: string; recipientFirstName: string; items: T[] }> {
    const groups = new Map<string, { phone: string; recipientFirstName: string; items: T[] }>();
    for (const item of items) {
        const key = item.reader.phoneKey;
        const group = groups.get(key) ?? { phone: item.reader.phone, recipientFirstName: item.reader.recipientFirstName, items: [] };
        group.items.push(item);
        groups.set(key, group);
    }
    for (const group of groups.values()) {
        group.items.sort((a, b) => Number(b.reader.route === 'own' && !b.reader.isSoma) - Number(a.reader.route === 'own' && !a.reader.isSoma));
    }
    return [...groups.values()];
}

/** «Eva», «Eva y Luis», «Eva, Luis y SOMA». */
export const joinNames = (names: string[]): string =>
    names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
