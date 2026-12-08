// Textos de WhatsApp de las sugerencias de préstamo (docs/sugerencias-de-prestamo.md §6).
// Constructores puros: los usa LoanSuggestionNotifierService y la galería (message-previews.ts).
import { money, safeInline, title, noticeGreeting, readByOther, type NoticeReader } from '../messaging/message-catalog';

export interface SuggestionTextInput {
    attributed: number;
    goal: number;
    own: number;
    gap: number;
    thresholdPercent: number;
    option: { amount: number; termMonths: number; interest: number; reachesGoal: boolean };
    payoutIfReach: number | null;
    payoutIfNot: number | null;
}

/** Monto estimado: en dólares enteros, siempre con money(). */
const about = (value: number) => money(Math.round(value));

const termText = (months: number) => (months === 1 ? 'a 1 mes (un solo pago)' : `a ${months} meses`);

/** La línea del préstamo que cubre (o acerca) la meta. */
function optionLine(input: SuggestionTextInput, other: boolean, name: string): string {
    const loan = `*${money(input.option.amount)} ${termText(input.option.termMonths)}*`;
    if (input.option.reachesGoal) {
        return `Un préstamo de ${loan} lo cubre (${money(input.option.interest)} de interés).`;
    }
    return `Un préstamo de ${loan}, el máximo del grupo, ${other ? `acerca a ${name}` : 'te acerca'} a esa meta (${money(input.option.interest)} de interés).`;
}

function outcomeLine(input: SuggestionTextInput, other: boolean): string | null {
    if (input.payoutIfReach == null || input.payoutIfNot == null || input.payoutIfReach <= input.payoutIfNot) return null;
    return other
        ? `Si llega, en diciembre recibiría unos ${about(input.payoutIfReach)} de interés; si no, unos ${about(input.payoutIfNot)}.`
        : `Si llegas, en diciembre recibirías unos ${about(input.payoutIfReach)} de interés; si no, unos ${about(input.payoutIfNot)}.`;
}

/** Al socio (o a quien recibe sus avisos): cuánto le falta para el umbral y qué préstamo lo cubre. */
export function buildLoanSuggestionMessage(input: NoticeReader & SuggestionTextInput & { firstName: string; groupName: string }): string {
    const other = readByOther(input);
    const name = safeInline(input.firstName, 'tu familiar');
    const savings = other ? `Los ahorros de cuota y agasajo de ${name}` : 'Tus ahorros de cuota y agasajo';
    const rule = other
        ? `Para recibirlo completo en diciembre, ${name} tiene que pagar al menos ${money(input.goal)} de interés en sus propios préstamos (el ${input.thresholdPercent} %). Con sus préstamos del año lleva ${money(input.own)}: le faltan *${money(input.gap)}*.`
        : `Para recibirlo completo en diciembre, tienes que pagar al menos ${money(input.goal)} de interés en tus propios préstamos (el ${input.thresholdPercent} %). Con tus préstamos del año llevas ${money(input.own)}: te faltan *${money(input.gap)}*.`;
    return [
        title(other ? 'Interés de diciembre' : 'Tu interés de diciembre'),
        `Grupo: ${safeInline(input.groupName)}`,
        noticeGreeting(input),
        `${savings} van a ganar unos ${about(input.attributed)} de interés este año.`,
        rule,
        optionLine(input, other, name),
        outcomeLine(input, other),
        'Es un cálculo con lo que el grupo presta hoy, así que puede cambiar.',
        other
            ? 'El préstamo se pide desde SOMA, en la sección Préstamo: https://bancasoma.online'
            : 'Puedes pedirlo desde SOMA, en la sección Préstamo: https://bancasoma.online',
    ].filter(Boolean).join('\n\n');
}

export interface SuggestionFamilyEntry extends SuggestionTextInput {
    firstName: string;
    /** Es quien lee el mensaje. */
    isReader: boolean;
}

/** UN mensaje para quien responde por varias personas (recipients.ts → groupByPhone). */
export function buildLoanSuggestionFamilyMessage(input: { recipientName: string; groupName: string; entries: SuggestionFamilyEntry[] }): string {
    const blocks = input.entries.map((e) => {
        const name = safeInline(e.firstName, 'tu familiar');
        const head = e.isReader
            ? `*Tú*: te faltan ${money(e.gap)} de interés para llegar a ${money(e.goal)}.`
            : `*${name}*: le faltan ${money(e.gap)} de interés para llegar a ${money(e.goal)}.`;
        const loan = `Un préstamo de ${money(e.option.amount)} ${termText(e.option.termMonths)} ${e.option.reachesGoal ? 'lo cubre' : 'acerca a la meta'} (${money(e.option.interest)} de interés).`;
        const outcome = e.payoutIfReach != null && e.payoutIfNot != null && e.payoutIfReach > e.payoutIfNot
            ? `Si ${e.isReader ? 'llegas' : 'llega'}: unos ${about(e.payoutIfReach)} en diciembre; si no, unos ${about(e.payoutIfNot)}.`
            : null;
        return [head, loan, outcome].filter(Boolean).join('\n');
    });
    const threshold = input.entries[0]?.thresholdPercent ?? 65;
    return [
        title('Interés de diciembre'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Hola, ${safeInline(input.recipientName, 'socio')}.`,
        `Para recibir completo en diciembre el interés de sus ahorros, cada socio tiene que pagar en sus propios préstamos al menos el ${threshold} % de ese interés. Esto es lo que falta en cada caso:`,
        blocks.join('\n\n'),
        'Es un cálculo con lo que el grupo presta hoy, así que puede cambiar. El préstamo se pide desde SOMA, en la sección Préstamo: https://bancasoma.online',
    ].join('\n\n');
}

/** Modo prueba: UN mensaje a la administración con a quién se le escribiría y un ejemplo. */
export function buildLoanSuggestionTestMessage(input: {
    groupName: string;
    monthName: string;
    people: Array<{ name: string; amount: number; termMonths: number }>;
    example: string | null;
}): string {
    const count = input.people.length;
    const lines = input.people.map((p) => `• ${safeInline(p.name)}: ${money(p.amount)} ${termText(p.termMonths)}`);
    return [
        '🧪 *Prueba: sugerencias de préstamo*',
        `Grupo: ${safeInline(input.groupName)}`,
        count
            ? `En ${input.monthName}, SOMA le escribiría a ${count === 1 ? '1 socio' : `${count} socios`} que no llegan al interés mínimo:`
            : `En ${input.monthName} no hay socios a quienes sugerirles un préstamo.`,
        count ? lines.join('\n') : null,
        input.example ? `*Así le llegaría a ${count === 1 ? 'esa persona' : 'la primera'}:*\n\n${input.example}` : null,
        'Nada de esto se envió a los socios. Para enviarlo de verdad, pasa las sugerencias a modo real en Configuración.',
    ].filter(Boolean).join('\n\n');
}
