// Textos de WhatsApp de las solicitudes de préstamo (docs/solicitudes-de-prestamo.md).
// Constructores puros: los usa LoanRequestsService para enviar y message-previews.ts para la
// galería, con los mismos datos. La aprobación sin cambios no tiene texto propio: al socio
// le llega el plan de pago de siempre (buildLoanPlanMessage).
import { money, safeInline, title } from '../messaging/message-catalog';

const months = (n: number): string => `${n} ${n === 1 ? 'mes' : 'meses'}`;

/** Aviso a la administración: un socio envió una solicitud. */
export function buildLoanRequestAdminAlertMessage(input: {
    memberName: string;
    groupName: string;
    amount: number;
    termMonths: number;
    reason?: string | null;
}): string {
    return [
        title('Solicitud de préstamo'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Socio: ${safeInline(input.memberName, 'Sin nombre')}`,
        `Pide ${money(input.amount)} a ${months(input.termMonths)}.`,
        input.reason ? `Motivo: ${safeInline(input.reason)}` : null,
        'Revísala en Caja → Préstamos → Solicitudes para aprobarla o rechazarla.',
    ]
        .filter(Boolean)
        .join('\n\n');
}

/** Al socio: la administración rechazó su solicitud, con el motivo. */
export function buildLoanRequestRejectedMessage(input: {
    firstName: string;
    groupName: string;
    amount: number;
    termMonths: number;
    reason: string;
}): string {
    return [
        title('Solicitud de préstamo'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Hola, ${safeInline(input.firstName, 'socio')}.`,
        `La administración revisó tu solicitud de ${money(input.amount)} a ${months(input.termMonths)} y *no la aprobó*. No se registró ningún préstamo ni cuota a tu nombre.`,
        `Motivo: ${safeInline(input.reason, 'No especificado')}.`,
        'Puedes enviar una nueva solicitud desde SOMA cuando quieras. Si tienes dudas, responde a este mensaje.',
    ].join('\n\n');
}

/**
 * Al socio: se aprobó con un monto, plazo o tasa distintos a los que pidió. Va antes del plan
 * de pago (que llega en un mensaje aparte con el calendario), así que solo explica qué cambió.
 */
export function buildLoanRequestAdjustedMessage(input: {
    firstName: string;
    groupName: string;
    requestedAmount: number;
    requestedTermMonths: number;
    requestedRate: number;
    approvedAmount: number;
    approvedTermMonths: number;
    approvedRate: number;
    note?: string | null;
}): string {
    const changes = [
        input.approvedAmount !== input.requestedAmount
            ? `• Monto: pediste ${money(input.requestedAmount)}, se aprobó ${money(input.approvedAmount)}.`
            : null,
        input.approvedTermMonths !== input.requestedTermMonths
            ? `• Plazo: pediste ${months(input.requestedTermMonths)}, se aprobó a ${months(input.approvedTermMonths)}.`
            : null,
        input.approvedRate !== input.requestedRate
            ? `• Interés: cuando pediste era ${input.requestedRate}% mensual; hoy el grupo cobra ${input.approvedRate}% mensual.`
            : null,
    ].filter(Boolean);
    return [
        title('Préstamo aprobado con cambios'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Hola, ${safeInline(input.firstName, 'socio')}.`,
        'La administración aprobó tu solicitud de préstamo, con estos cambios:',
        changes.join('\n'),
        input.note ? `Nota de la administración: ${safeInline(input.note)}.` : null,
        'En un mensaje aparte te llega el plan de pago con las cuotas y sus fechas.',
    ]
        .filter(Boolean)
        .join('\n\n');
}

/** Enlace público del video «Pide un préstamo» (frontend/src/app/ayuda/prestamo). */
export const LOAN_TUTORIAL_URL = 'https://bancasoma.online/ayuda/prestamo';
export const SOMA_URL = 'https://bancasoma.online';

/**
 * Respuesta a quien pide un préstamo por WhatsApp: los préstamos se piden desde SOMA. Si ya
 * tiene una solicitud en revisión, se le recuerda esa en vez de mandarlo a pedir otra.
 */
export function buildLoanInquiryReplyMessage(input: {
    firstName: string;
    pending?: { amount: number; termMonths: number; groupName: string } | null;
    /** Si lo pidió en un grupo de WhatsApp: el nombre del grupo de SOMA vinculado a ese chat. */
    fromGroupChat?: string | null;
}): string {
    const hello = input.fromGroupChat
        ? `Hola, ${safeInline(input.firstName, 'socio')}. Vimos tu mensaje en el chat del grupo «${safeInline(input.fromGroupChat)}» y te escribimos por aquí.`
        : `Hola, ${safeInline(input.firstName, 'socio')}.`;
    if (input.pending) {
        return [
            title('Tu solicitud de préstamo'),
            hello,
            `Ya tienes una solicitud de ${money(input.pending.amount)} a ${months(input.pending.termMonths)} *en revisión* en ${safeInline(input.pending.groupName)}. La administración te responde por aquí apenas la revise.`,
            `Puedes verla o cancelarla en SOMA, en la sección *Préstamo*: ${SOMA_URL}`,
        ].join('\n\n');
    }
    return [
        title('¿Necesitas un préstamo?'),
        hello,
        'Los préstamos se piden desde SOMA, no por mensaje: así queda todo registrado y ves tu plan de pago antes de enviar la solicitud.',
        `1. Entra a ${SOMA_URL} con tu cédula y tu contraseña.\n2. Abre tu grupo y toca *Préstamo*.\n3. Toca *Nueva solicitud*, elige el monto y los meses, y envíala.`,
        `Mira este video corto que te muestra cómo hacerlo: ${LOAN_TUTORIAL_URL}`,
        'La administración revisa tu solicitud y te responde por aquí.',
    ].join('\n\n');
}
