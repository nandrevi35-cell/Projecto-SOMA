import { money, noticeGreeting, readByOther, safeInline, title, type NoticeReader } from '../messaging/message-catalog';

// «Pagar con ahorro» (docs/pagar-con-ahorro.md): avisos por WhatsApp. Ejemplos en message-previews.ts.

const CONCEPT: Record<string, string> = {
    fee: 'cuota',
    agasajo: 'agasajo',
    adminFee: 'gestión',
    loan_capital: 'préstamo (capital)',
    loan_interest: 'préstamo (interés)',
    loan_payment: 'cuota de préstamo',
    fine: 'multa',
};
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export interface SavingsPaidItem { type: string; period: string; amount: number }

/** «• Préstamo (capital) de diciembre: $195.00». Suma los tramos del mismo cargo. También lo usa
 * el aviso del cierre para lo descontado del fondo (docs/fondo-del-cierre.md). */
export function itemLines(items: SavingsPaidItem[]): string[] {
    const merged = new Map<string, SavingsPaidItem>();
    for (const item of items) {
        const key = `${item.type}|${item.period}`;
        const prev = merged.get(key);
        merged.set(key, { ...item, amount: Math.round(((prev?.amount ?? 0) + item.amount) * 100) / 100 });
    }
    return [...merged.values()].map((item) => {
        const month = MONTHS[Number(item.period.slice(5, 7)) - 1];
        const concept = CONCEPT[item.type] ?? 'valor';
        const label = concept.charAt(0).toUpperCase() + concept.slice(1);
        return `• ${label}${month ? ` de ${month}` : ''}: *${money(item.amount)}*`;
    });
}

/**
 * Al socio cuyos valores se pagaron (o a quien recibe sus avisos): la confirmación del pago.
 * `payerName` es quien puso el ahorro; null = su propio ahorro.
 */
export function buildSavingsPaymentMemberMessage(input: NoticeReader & {
    firstName: string;
    groupName: string;
    payerName: string | null;
    amount: number;
    items: SavingsPaidItem[];
    stillOwed: number;
    /** El dinero salió del fondo del cierre de `payerName` (docs/fondo-del-cierre.md), no de su ahorro. */
    fromCloseoutFund?: boolean;
}): string {
    const other = readByOther(input);
    const whose = other ? `de los valores pendientes de ${safeInline(input.firstName, 'tu familiar')}` : 'de tus valores pendientes';
    const from = input.payerName
        ? `con ${input.fromCloseoutFund ? 'lo que le toca en el cierre del año a' : 'el ahorro de'} *${safeInline(input.payerName, 'otro socio')}*`
        : `con ${other ? 'su' : 'tu'} propio ahorro del grupo, que en el cierre del año ${other ? 'se le devuelve' : 'se te devuelve'} con ese valor menos`;
    const lines = [
        title('Pago registrado'),
        noticeGreeting(input),
        `En *${safeInline(input.groupName, 'tu grupo')}* se pagaron *${money(input.amount)}* ${whose}, ${from}.`,
        itemLines(input.items).join('\n'),
        input.stillOwed > 0
            ? `Todavía ${other ? 'tiene' : 'tienes'} valores pendientes por *${money(input.stillOwed)}*.`
            : `${other ? 'Ya no tiene' : 'Ya no tienes'} nada más por pagar en este grupo.`,
        'Si tienes dudas, escríbele a la administración.',
    ];
    return lines.join('\n\n');
}

/** A quien puso el ahorro: cuánto se tomó y para quién. Se descuenta de su entrega del cierre. */
export function buildSavingsPaymentPayerMessage(input: NoticeReader & {
    firstName: string;
    groupName: string;
    memberName: string;
    amount: number;
}): string {
    const other = readByOther(input);
    return [
        title('Se usó tu ahorro'),
        noticeGreeting(input),
        `En *${safeInline(input.groupName, 'tu grupo')}* se tomaron *${money(input.amount)}* ${other ? `del ahorro de ${safeInline(input.firstName, 'tu familiar')}` : 'de tu ahorro'} para pagar valores pendientes de *${safeInline(input.memberName, 'otro socio')}*, como se acordó con la administración.`,
        `Ese valor se descuenta de lo que ${other ? 'se le devuelve' : 'se te devuelve'} en el cierre del año.`,
        'Si no estás de acuerdo, escríbele a la administración.',
    ].join('\n\n');
}

/**
 * Al dueño del fondo del cierre (docs/fondo-del-cierre.md) cuando la administración descuenta de
 * él para pagar valores pendientes, suyos o de otra persona: cuánto, de qué y cuánto le queda por
 * recibir. `forName` = de quién eran los valores (null = suyos).
 */
export function buildCloseoutFundDebitMessage(input: NoticeReader & {
    firstName: string;
    groupName: string;
    amount: number;
    items: SavingsPaidItem[];
    forName: string | null;
    remaining: number;
}): string {
    const other = readByOther(input);
    const whose = input.forName
        ? `valores pendientes de *${safeInline(input.forName, 'otro socio')}*, como se acordó con la administración`
        : `${other ? 'sus' : 'tus'} valores pendientes`;
    return [
        title('Descuento de tu cierre'),
        noticeGreeting(input),
        `De lo que ${other ? 'le' : 'te'} corresponde en el cierre del año de *${safeInline(input.groupName, 'tu grupo')}* se pagaron *${money(input.amount)}* en ${whose}:`,
        itemLines(input.items).join('\n'),
        input.remaining > 0
            ? `${other ? 'Le' : 'Te'} queda por recibir: *${money(input.remaining)}*.`
            : `Con esto ${other ? 'se usó todo lo que le correspondía' : 'se usó todo lo que te correspondía'} en el cierre.`,
        'Si tienes dudas, escríbele a la administración.',
    ].join('\n\n');
}
