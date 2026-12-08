// Textos de WhatsApp de las propuestas de préstamo (docs/sugerencias-de-prestamo.md §6). SOMA le
// pregunta a UN socio a la vez si le interesa un préstamo que lo lleva al umbral del cierre; él
// responde 1, 2 o NO. Constructores puros: los usa LoanOffersService y la galería.
import { ecDate, money, safeInline, title, noticeGreeting, readByOther, type NoticeReader } from '../messaging/message-catalog';

export interface OfferOptionText {
    amount: number;
    termMonths: number;
    interest: number;
    /** Cuota mensual (capital + interés). */
    monthly: number;
    reachesGoal: boolean;
}

export interface OfferTextInput {
    groupName: string;
    attributed: number;
    goal: number;
    own: number;
    gap: number;
    thresholdPercent: number;
    options: OfferOptionText[];
    payoutIfReach: number | null;
    payoutIfNot: number | null;
    /** Hasta cuándo se espera la respuesta. */
    expiresAt: Date | string;
}

/** Monto estimado, en dólares enteros, siempre con money(). */
const about = (value: number) => money(Math.round(value));

const termText = (months: number) => (months === 1 ? 'a 1 mes' : `a ${months} meses`);

/** Hora de Ecuador «10:30». */
export const ecTime = (value: Date | string): string => new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(value));

const optionLine = (o: OfferOptionText, i: number) => {
    const pay = o.termMonths === 1 ? `un solo pago de ${money(o.monthly)}` : `${money(o.monthly)} al mes`;
    return `*${i + 1}.* ${money(o.amount)} ${termText(o.termMonths)}: ${pay} (${money(o.interest)} de interés)${o.reachesGoal ? '' : ', el máximo del grupo'}`;
};

/** La pregunta: cuánto le falta, el préstamo que lo cubre y «Responde 1, 2 o NO». */
export function buildLoanOfferMessage(input: NoticeReader & OfferTextInput & { firstName: string }): string {
    const other = readByOther(input);
    const name = safeInline(input.firstName, 'tu familiar');
    const savings = other ? `Los ahorros de cuota y agasajo de ${name}` : 'Tus ahorros de cuota y agasajo';
    const rule = other
        ? `Para recibirlo completo en diciembre, ${name} tiene que pagar al menos ${money(input.goal)} de interés en sus propios préstamos (el ${input.thresholdPercent} %). Con sus préstamos del año lleva ${money(input.own)}: le faltan *${money(input.gap)}*.`
        : `Para recibirlo completo en diciembre, tienes que pagar al menos ${money(input.goal)} de interés en tus propios préstamos (el ${input.thresholdPercent} %). Con tus préstamos del año llevas ${money(input.own)}: te faltan *${money(input.gap)}*.`;
    const many = input.options.length > 1;
    const reserved = other
        ? `El grupo tiene dinero para prestarle a ${name}. ${many ? 'Le reservamos uno de estos préstamos' : 'Le reservamos este préstamo'}:`
        : `El grupo tiene dinero para prestarte. ${many ? 'Te reservamos uno de estos préstamos' : 'Te reservamos este préstamo'}:`;
    const outcome = input.payoutIfReach != null && input.payoutIfNot != null && input.payoutIfReach > input.payoutIfNot
        ? (other
            ? `Si llega, en diciembre recibiría unos ${about(input.payoutIfReach)} de interés; si no, unos ${about(input.payoutIfNot)}.`
            : `Si llegas, en diciembre recibirías unos ${about(input.payoutIfReach)} de interés; si no, unos ${about(input.payoutIfNot)}.`)
        : null;
    const answer = many ? 'Responde *1* o *2* para pedirlo, o *NO* si no interesa.' : 'Responde *1* para pedirlo, o *NO* si no interesa.';
    return [
        title(other ? 'Un préstamo para el interés de diciembre' : 'Un préstamo para tu interés de diciembre'),
        `Grupo: ${safeInline(input.groupName)}`,
        noticeGreeting(input),
        `${savings} van a ganar unos ${about(input.attributed)} de interés este año.`,
        rule,
        reserved,
        input.options.map(optionLine).join('\n'),
        outcome,
        `${answer} Con la respuesta registramos la solicitud${other ? ` a nombre de ${name}` : ''} y la administración la revisa como siempre.`,
        `Esperamos la respuesta hasta el ${ecDate(input.expiresAt)} a las ${ecTime(input.expiresAt)}. Después se lo ofrecemos a otra persona del grupo.`,
    ].filter(Boolean).join('\n\n');
}

/** Eligió una opción y la solicitud quedó registrada. */
export function buildLoanOfferAcceptedMessage(input: NoticeReader & { firstName: string; groupName: string; amount: number; termMonths: number }): string {
    const other = readByOther(input);
    const name = safeInline(input.firstName, 'tu familiar');
    return [
        title('Solicitud registrada'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Listo: registramos la solicitud de préstamo de *${money(input.amount)} ${termText(input.termMonths)}*${other ? ` a nombre de ${name}` : ''}.`,
        'Todavía no es un préstamo: la administración la revisa y te escribimos con la respuesta.',
    ].join('\n\n');
}

/** Dijo que no. */
export function buildLoanOfferDeclinedMessage(input: { groupName: string }): string {
    return [
        title('Propuesta de préstamo'),
        `Grupo: ${safeInline(input.groupName)}`,
        'Entendido, no registramos nada. Si más adelante se necesita un préstamo, se puede pedir desde SOMA, en la sección Préstamo: https://bancasoma.online',
    ].join('\n\n');
}

/** Respondió «sí» pero hay dos opciones: falta saber cuál. */
export function buildLoanOfferWhichMessage(input: { options: OfferOptionText[] }): string {
    return [
        title('Propuesta de préstamo'),
        'Para registrar la solicitud, responde con el número del préstamo que prefieres:',
        input.options.map(optionLine).join('\n'),
        'O responde *NO* si no interesa.',
    ].join('\n\n');
}

/** Eligió, pero la solicitud no se pudo registrar (p. ej. ya pidió otra o cambió algo). */
export function buildLoanOfferFailedMessage(input: { groupName: string; reason: string }): string {
    return [
        title('Propuesta de préstamo'),
        `Grupo: ${safeInline(input.groupName)}`,
        `No pudimos registrar la solicitud: ${safeInline(input.reason, 'algo cambió desde la propuesta')}`,
        'Si todavía se necesita el préstamo, se puede pedir desde SOMA, en la sección Préstamo: https://bancasoma.online',
    ].join('\n\n');
}

/** Modo prueba: la pregunta le llega a la administración, que puede responder para probar. */
export function buildLoanOfferTestMessage(input: { memberName: string; example: string }): string {
    return [
        `🧪 *Prueba: a ${safeInline(input.memberName)} le llegaría esto*`,
        input.example,
        'Puedes responder 1, 2 o NO para probar la respuesta: en prueba no se registra ninguna solicitud y nada le llega al socio.',
    ].join('\n\n');
}

/** Modo prueba: lo que pasaría con la respuesta de la administración. */
export function buildLoanOfferTestAnswerMessage(input: { memberName: string; amount: number | null; termMonths: number | null }): string {
    return [
        '🧪 *Prueba: sugerencias de préstamo*',
        input.amount != null && input.termMonths != null
            ? `Aquí SOMA registraría la solicitud de ${money(input.amount)} ${termText(input.termMonths)} a nombre de ${safeInline(input.memberName)}, y la administración la revisaría como siempre.`
            : `Aquí SOMA le respondería a ${safeInline(input.memberName)} que no se registró nada, y le preguntaría a la siguiente persona.`,
    ].join('\n\n');
}
