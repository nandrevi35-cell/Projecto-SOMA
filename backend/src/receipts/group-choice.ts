import { normalize } from './dependent-mention';
import { detectExtraSavingsIntent } from './extra-savings-intent';
import { ecuadorPeriodKey } from '../notifications/fine-utils';
import { toCents } from '../common/money';

/** Un grupo posible para un comprobante cuyo teléfono está en más de un grupo. */
export interface GroupOption {
    groupId: string;
    name: string;
    slug: string;
    cycleYear: number;
    /** El remitente está en ese grupo como responsable de SOMA (no a nombre propio). */
    asSoma: boolean;
    /** Grupo cerrado (ciclo terminado o cierre congelado, groups/group-closed.ts). */
    closed?: boolean;
}

export type GroupChoiceSource = 'answer' | 'whatsapp_group' | 'text' | 'exact' | 'open' | 'pending' | 'amount';

/** Un cargo pendiente o parcial del remitente (o de quien paga con su teléfono). */
export interface PendingCharge {
    groupId: string;
    dueDate: Date;
    /** Lo que falta de la base, sin multa. */
    pending: number;
}

/**
 * Los grupos a los que puede ir un pago de cuotas, según lo que debe: primero los que tienen
 * algo vencido o que vence en el mes del comprobante (hora de Ecuador); si en ninguno vence
 * nada todavía, los del vencimiento más próximo. Un grupo cuyo ciclo aún no empieza (en
 * diciembre, el del año siguiente) solo tiene cargos que vencen después, así que nunca le
 * gana a uno donde hoy se debe algo.
 */
export function pendingFocus(charges: PendingCharge[], receivedAt: Date): { groupIds: string[]; charges: PendingCharge[] } {
    if (!charges.length) return { groupIds: [], charges: [] };
    const month = ecuadorPeriodKey(receivedAt);
    const keyed = charges.map((c) => ({ c, key: ecuadorPeriodKey(new Date(c.dueDate)) }));
    const dueNow = keyed.filter((k) => k.key <= month);
    const nearest = keyed.reduce((min, k) => (k.key < min ? k.key : min), keyed[0].key);
    const focus = (dueNow.length ? dueNow : keyed.filter((k) => k.key === nearest)).map((k) => k.c);
    return { groupIds: [...new Set(focus.map((c) => c.groupId))], charges: focus };
}

/**
 * Entre varios grupos con deuda, el único donde el monto del comprobante es justo lo que
 * debe ahí (el total de esos cargos o uno de ellos). Null si no hay uno solo.
 */
export function groupByAmount(focus: PendingCharge[], groupIds: string[], amount?: number | null): string | null {
    if (amount === undefined || amount === null || !(amount > 0)) return null;
    const target = toCents(amount);
    const hits = groupIds.filter((groupId) => {
        const mine = focus.filter((c) => c.groupId === groupId).map((c) => toCents(c.pending));
        return mine.includes(target) || mine.reduce((a, b) => a + b, 0) === target;
    });
    return hits.length === 1 ? hits[0] : null;
}

const words = (value: string) => normalize(value).replace(/[^a-z0-9]+/g, ' ').trim();

// En un texto libre "soma" suele ser la caja ("te mando el pago de soma"), así que solo
// cuentan frases que dicen que se paga A NOMBRE de SOMA. En la respuesta a la pregunta sí
// basta la palabra, porque ahí la opción dice «a nombre de SOMA».
const ON_BEHALF_OF_SOMA = /\b(a nombre de|de parte de|en nombre de) soma\b/;

/**
 * Busca en lo que escribió el socio (texto del comprobante o un mensaje cercano) a qué grupo
 * va el pago: el año del ciclo, el nombre o el código del grupo, o «a nombre de SOMA». Solo
 * decide si UNA opción coincide; si nada o varias coinciden, devuelve null (nunca adivina).
 */
export function groupFromText(text: string, options: GroupOption[], answer = false): string | null {
    const said = ` ${words(text)} `;
    if (!said.trim()) return null;
    const unique = (hits: GroupOption[]) => (new Set(hits.map((o) => o.groupId)).size === 1 ? hits[0].groupId : null);

    const byName = options.filter((o) => (o.slug && said.includes(` ${words(o.slug)} `))
        || (words(o.name).length >= 6 && said.includes(` ${words(o.name)} `)));
    if (byName.length) return unique(byName);

    const years = new Set([...said.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1])));
    const byYear = options.filter((o) => years.has(o.cycleYear));
    if (byYear.length) return unique(byYear);

    const somaSaid = answer ? /\bsoma\b/.test(said) : ON_BEHALF_OF_SOMA.test(said);
    if (somaSaid) {
        const soma = options.filter((o) => o.asSoma);
        if (soma.length) return unique(soma);
    }
    return null;
}

/** La respuesta a «¿Para qué grupo es este pago?»: el número de la opción, o el texto. */
export function parseGroupAnswer(text: string, options: GroupOption[]): string | null {
    const number = /^\s*\*?\s*(\d{1,2})\s*\*?\s*[.)]?\s*$/.exec(text || '');
    if (number) return options[Number(number[1]) - 1]?.groupId ?? null;
    return groupFromText(text, options, true);
}

/** Cómo se presenta cada opción en la pregunta. */
export function groupOptionLabel(option: GroupOption): string {
    return option.asSoma ? `${option.name} (a nombre de SOMA)` : option.name;
}

/**
 * Elige el grupo de un comprobante entre los del remitente, en este orden:
 *
 * 1. Lo que contestó a la pregunta de SOMA.
 * 2. El grupo de WhatsApp de donde llegó, si está vinculado a uno de sus grupos y ese grupo
 *    está entre los que hoy le cobran (o ninguno le cobra nada).
 * 3. Lo que escribió junto al comprobante.
 * 4. El único grupo ABIERTO donde el monto se reparte exacto entre lo que debe hoy
 *    (`exactGroupIds`, calculado con AllocationService: solo cargos vencidos o del mes, sin
 *    ambigüedad). Es la prueba más fuerte de a dónde va un pago; si calza en dos, no decide.
 * 5. Si solo uno de sus grupos sigue abierto, ese: un grupo cerrado (su ciclo terminó o su
 *    cierre se congeló) ya no recibe pagos sin que el socio lo diga.
 * 6. El único grupo donde tiene algo vencido o por vencer este mes (`pendingFocus`); si en
 *    ninguno vence nada este mes, el del vencimiento más próximo. Un pago de cuotas no va a
 *    un grupo que todavía no empieza mientras en otro debe algo hoy.
 * 7. Si en varios debe algo ahora, el único donde el monto es justo lo que debe ahí.
 *
 * `pendingCharges` son los cargos pendientes o parciales del remitente o de quienes pagan con
 * su teléfono. Un depósito de ahorro extra no paga cargos, así que para él no cuentan.
 * Null = sigue sin saberse.
 */
export function chooseGroup(input: {
    options: GroupOption[];
    answeredGroupId?: string | null;
    chatGroupId?: string | null;
    text?: string | null;
    pendingCharges?: PendingCharge[] | null;
    receivedAt?: Date | null;
    amount?: number | null;
    /** Grupos donde el monto se reparte exacto y sin ambigüedad (ver regla 4). */
    exactGroupIds?: string[] | null;
}): { groupId: string; source: GroupChoiceSource } | null {
    const has = (id?: string | null) => !!id && input.options.some((o) => o.groupId === id);
    if (has(input.answeredGroupId)) return { groupId: input.answeredGroupId!, source: 'answer' };

    const deposit = detectExtraSavingsIntent(input.text) !== 'none';
    const charges = deposit ? [] : (input.pendingCharges ?? []).filter((c) => has(c.groupId));
    const focus = pendingFocus(charges, input.receivedAt ?? new Date());
    const owesThere = (id: string) => focus.groupIds.length === 0 || focus.groupIds.includes(id);

    if (has(input.chatGroupId) && owesThere(input.chatGroupId!)) return { groupId: input.chatGroupId!, source: 'whatsapp_group' };
    const fromText = input.text ? groupFromText(input.text, input.options) : null;
    if (fromText) return { groupId: fromText, source: 'text' };
    const open = input.options.filter((o) => !o.closed);
    const exact = deposit ? [] : [...new Set(input.exactGroupIds ?? [])].filter((id) => open.some((o) => o.groupId === id));
    if (exact.length === 1) return { groupId: exact[0], source: 'exact' };
    if (open.length === 1 && open.length < input.options.length) return { groupId: open[0].groupId, source: 'open' };
    if (focus.groupIds.length === 1) return { groupId: focus.groupIds[0], source: 'pending' };
    const byAmount = groupByAmount(focus.charges, focus.groupIds, input.amount);
    if (byAmount) return { groupId: byAmount, source: 'amount' };
    return null;
}

/**
 * El código único de un grupo (p. ej. «SOMA-7K3Q», o «vincular SOMA-7K3Q») enviado dentro de
 * un grupo de WhatsApp. Devuelve el código en mayúsculas, o null si el mensaje es otra cosa.
 */
export function parseLinkCommand(text: string): string | null {
    const match = /^\s*(?:vincular\s+)?(soma-[a-z0-9]{4})\s*$/i.exec(text || '');
    return match ? match[1].toUpperCase() : null;
}
