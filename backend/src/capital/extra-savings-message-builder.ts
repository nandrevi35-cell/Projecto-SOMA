// Textos de WhatsApp del ahorro extra (docs/ahorro-extra.md §4.5, estilo de
// docs/whatsapp-messages.md). Constructores puros: los usa ExtraSavingsService para enviar y
// message-previews.ts para la galería, con los mismos datos.
import { ecDate, money, safeInline, title } from '../messaging/message-catalog';

/** Al socio: se registró su depósito de ahorro extra. */
export function buildExtraSavingsDepositMessage(input: {
    firstName: string;
    groupName: string;
    amount: number;
    date: Date | string;
    extraBalance: number;
}): string {
    return [
        title('Ahorro extra'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Hola, ${safeInline(input.firstName, 'socio')}.`,
        `Registramos tu depósito de ahorro extra de ${money(input.amount)} del ${ecDate(input.date)}.`,
        `Tu ahorro extra ahora es de ${money(input.extraBalance)}. Desde el próximo préstamo o actividad del grupo empieza a ganar interés según lo que financie.`,
        'Puedes ver cómo trabaja tu dinero en SOMA, en tu Resumen.',
    ].join('\n\n');
}

/** A la administración: un socio pidió retirar ahorro extra. */
export function buildExtraSavingsWithdrawalAdminMessage(input: {
    memberName: string;
    groupName: string;
    amount: number;
    freeNow: number;
    reason?: string | null;
}): string {
    return [
        title('Retiro de ahorro extra'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Socio: ${safeInline(input.memberName, 'Sin nombre')}`,
        `Pide retirar ${money(input.amount)}. Hoy tiene libre ${money(input.freeNow)} (lo demás está prestado y vuelve con las cuotas).`,
        input.reason ? `Motivo: ${safeInline(input.reason)}` : null,
        'Revísalo en Caja → Ahorro extra → Retiros para aprobarlo o rechazarlo.',
    ]
        .filter(Boolean)
        .join('\n\n');
}

/** Al socio: se aprobó su retiro; cuándo y cuánto se le entrega. */
export function buildExtraSavingsWithdrawalApprovedMessage(input: {
    firstName: string;
    groupName: string;
    amount: number;
    freeNow: number;
    deliveryDate: Date | string;
    note?: string | null;
}): string {
    const now = Math.min(input.freeNow, input.amount);
    const waiting = Math.max(0, input.amount - now);
    return [
        title('Retiro de ahorro extra'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Hola, ${safeInline(input.firstName, 'socio')}.`,
        `La administración aprobó tu retiro de ${money(input.amount)}.`,
        `El ${ecDate(input.deliveryDate)} (día de corte) se te entrega ${money(now)}.`,
        waiting > 0
            ? `Los otros ${money(waiting)} están prestados a socios y vuelven con sus cuotas: te los entregamos en los siguientes días de corte, a medida que regresen. Mientras tanto tu ahorro extra no se presta de nuevo.`
            : null,
        input.note ? `Nota de la administración: ${safeInline(input.note)}.` : null,
    ]
        .filter(Boolean)
        .join('\n\n');
}

/** Al socio: se rechazó su retiro, con el motivo. */
export function buildExtraSavingsWithdrawalRejectedMessage(input: {
    firstName: string;
    groupName: string;
    amount: number;
    reason: string;
}): string {
    return [
        title('Retiro de ahorro extra'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Hola, ${safeInline(input.firstName, 'socio')}.`,
        `La administración revisó tu pedido de retirar ${money(input.amount)} y *no lo aprobó*. Tu ahorro extra sigue igual.`,
        `Motivo: ${safeInline(input.reason, 'No especificado')}.`,
        'Si tienes dudas, responde a este mensaje.',
    ].join('\n\n');
}

/** Al socio: se le entregó (parte de) su retiro. */
export function buildExtraSavingsDeliveryMessage(input: {
    firstName: string;
    groupName: string;
    amount: number;
    date: Date | string;
    remaining: number;
    extraBalance: number;
}): string {
    return [
        title('Retiro de ahorro extra'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Hola, ${safeInline(input.firstName, 'socio')}.`,
        `El ${ecDate(input.date)} se te entregó ${money(input.amount)} de tu ahorro extra.`,
        input.remaining > 0
            ? `Quedan ${money(input.remaining)} por entregarte cuando vuelvan de los préstamos; te avisamos en cada entrega.`
            : 'Con esto tu retiro quedó completo.',
        `Tu ahorro extra ahora es de ${money(input.extraBalance)}.`,
    ].join('\n\n');
}
