import { normalize } from './dependent-mention';
import { detectExtraSavingsIntent } from './extra-savings-intent';

/** Un grupo posible para un comprobante cuyo teléfono está en más de un grupo. */
export interface GroupOption {
    groupId: string;
    name: string;
    slug: string;
    cycleYear: number;
    /** El remitente está en ese grupo como responsable de SOMA (no a nombre propio). */
    asSoma: boolean;
}

export type GroupChoiceSource = 'answer' | 'whatsapp_group' | 'text' | 'pending';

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
 *    tiene algo por cobrarle (o ninguno lo tiene).
 * 3. Lo que escribió junto al comprobante.
 * 4. El único grupo donde tiene algo por pagar: un pago de cuotas no puede ir a un grupo
 *    donde no debe nada (en diciembre el grupo nuevo aún no tiene cargos).
 *
 * `pendingGroupIds` son los grupos donde el remitente o sus dependientes tienen cargos
 * pendientes o parciales. Un depósito de ahorro extra no paga cargos, así que para él no
 * cuenta. Null = sigue sin saberse.
 */
export function chooseGroup(input: {
    options: GroupOption[];
    answeredGroupId?: string | null;
    chatGroupId?: string | null;
    text?: string | null;
    pendingGroupIds?: string[] | null;
}): { groupId: string; source: GroupChoiceSource } | null {
    const has = (id?: string | null) => !!id && input.options.some((o) => o.groupId === id);
    if (has(input.answeredGroupId)) return { groupId: input.answeredGroupId!, source: 'answer' };

    const deposit = detectExtraSavingsIntent(input.text) !== 'none';
    const pending = deposit ? [] : input.options.filter((o) => (input.pendingGroupIds ?? []).includes(o.groupId));
    const owesThere = (id: string) => pending.length === 0 || pending.some((o) => o.groupId === id);

    if (has(input.chatGroupId) && owesThere(input.chatGroupId!)) return { groupId: input.chatGroupId!, source: 'whatsapp_group' };
    const fromText = input.text ? groupFromText(input.text, input.options) : null;
    if (fromText) return { groupId: fromText, source: 'text' };
    if (pending.length === 1) return { groupId: pending[0].groupId, source: 'pending' };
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
