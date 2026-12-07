// Textos de WhatsApp del pago de la gestión al administrador (docs/pago-de-gestion.md).
// Constructores puros: los usa AdminFeePayoutService y la galería de message-previews.ts.
import { ecDate, money, noticeGreeting, readByOther, safeInline, title, type NoticeReader } from '../messaging/message-catalog';
import { joinNames } from '../messaging/recipients';
import { periodLabel, periodMonth } from './admin-fee-payout';

export interface AdminFeeCoverEntry {
    /** Nombre de la persona del aviso; `own` = es quien lee el mensaje. */
    firstName: string;
    own: boolean;
    period: string;
    amount: number;
    /** Lo que se tomó de su ahorro (cuota + agasajo). */
    fromSavings: number;
    /** Lo que puso el grupo porque su ahorro no alcanzaba. */
    fromFund: number;
}

const sourceLine = (e: AdminFeeCoverEntry, whose: string): string => {
    if (e.fromSavings > 0 && e.fromFund > 0) {
        return `Se tomaron ${money(e.fromSavings)} ${whose} y el grupo puso ${money(e.fromFund)}, porque el ahorro no alcanzaba.`;
    }
    if (e.fromSavings > 0) return `Se tomaron ${money(e.fromSavings)} ${whose}.`;
    return `El ahorro no alcanzaba, así que el grupo puso ${money(e.fromFund)}.`;
};

/**
 * Al socio (o a quien recibe sus avisos): su gestión del mes no estaba pagada al corte y se cubrió
 * con su ahorro (o con dinero del grupo). Sigue pendiente; al pagarla, el ahorro vuelve.
 */
export function buildAdminFeeCoverMessage(input: NoticeReader & {
    firstName: string;
    groupName: string;
    period: string;
    dueDate: Date | string;
    amount: number;
    fromSavings: number;
    fromFund: number;
}): string {
    const other = readByOther(input);
    const name = safeInline(input.firstName, 'tu familiar');
    const entry: AdminFeeCoverEntry = { firstName: input.firstName, own: !other, period: input.period, amount: input.amount, fromSavings: input.fromSavings, fromFund: input.fromFund };
    const whose = other ? `del ahorro de ${name}` : 'de tu ahorro';
    const back = input.fromSavings > 0
        ? other ? `Cuando ${name} la pague, su ahorro vuelve a quedar completo.` : 'Cuando la pagues, tu ahorro vuelve a quedar completo.'
        : other ? `Cuando ${name} la pague, ese dinero vuelve al grupo.` : 'Cuando la pagues, ese dinero vuelve al grupo.';
    return [
        title('Cuota de gestión'),
        `Grupo: ${safeInline(input.groupName)}`,
        noticeGreeting(input),
        `La cuota de gestión de *${periodMonth(input.period)}* (${money(input.amount)}) vencía el ${ecDate(input.dueDate)} y no estaba pagada. Ese dinero cubre los gastos del grupo y se entrega a la administración cada mes, así que se cubrió así:`,
        sourceLine(entry, whose),
        `La cuota de gestión sigue pendiente y no tiene multa. ${back}`,
    ].join('\n\n');
}

/** UN mensaje para quien responde por varias personas a las que se les cubrió la gestión. */
export function buildAdminFeeCoverFamilyMessage(input: {
    recipientName: string;
    groupName: string;
    entries: AdminFeeCoverEntry[];
}): string {
    const others = [...new Set(input.entries.filter((e) => !e.own).map((e) => safeInline(e.firstName, 'tu familiar')))];
    const hasOwn = input.entries.some((e) => e.own);
    const plural = input.entries.length > 1;
    const about = hasOwn
        ? others.length ? `tu cuota de gestión y la de ${joinNames(others)}` : 'tu cuota de gestión'
        : `${plural ? 'las cuotas' : 'la cuota'} de gestión de ${joinNames(others)}`;
    const blocks = input.entries.map((e) => {
        const name = safeInline(e.firstName, 'tu familiar');
        return [
            `*${e.own ? 'Tú' : name} · ${periodMonth(e.period)} · ${money(e.amount)}*`,
            sourceLine(e, e.own ? 'de tu ahorro' : `del ahorro de ${name}`),
        ].join('\n');
    });
    return [
        title('Cuota de gestión'),
        `Grupo: ${safeInline(input.groupName)}`,
        `Hola, ${safeInline(input.recipientName, 'socio')}. Te escribimos por ${about}: ${plural ? 'vencían y no estaban pagadas' : 'vencía y no estaba pagada'}. Ese dinero cubre los gastos del grupo y se entrega a la administración cada mes, así que se cubrió así:`,
        ...blocks,
        plural
            ? 'Las cuotas de gestión siguen pendientes y no tienen multa. Cuando se paguen, el ahorro vuelve a quedar completo (o el dinero vuelve al grupo).'
            : 'La cuota de gestión sigue pendiente y no tiene multa. Cuando se pague, el ahorro vuelve a quedar completo (o el dinero vuelve al grupo).',
    ].join('\n\n');
}

/** A la administración: la gestión del mes pasó a su cuenta personal. Nombres y montos, nunca ids. */
export function buildAdminFeePayoutAdminMessage(input: {
    groupName: string;
    period: string;
    recipientName: string;
    total: number;
    paid: number;
    paidCount: number;
    savings: number;
    fund: number;
    coveredCount: number;
}): string {
    const lines = [
        `• Pagada por los socios: ${money(input.paid)} (${input.paidCount} ${input.paidCount === 1 ? 'socio' : 'socios'}).`,
    ];
    if (input.coveredCount > 0) {
        lines.push(`• Cubierta con el ahorro: ${money(input.savings)}.`);
        if (input.fund > 0) lines.push(`• Puesta por el grupo: ${money(input.fund)}.`);
        lines.push(`${input.coveredCount} ${input.coveredCount === 1 ? 'socio todavía la debe' : 'socios todavía la deben'}; se les avisó y, cuando paguen, el dinero vuelve a su ahorro.`);
    }
    return [
        title('Gestión del mes'),
        `Grupo: ${safeInline(input.groupName)}`,
        `La gestión de *${periodLabel(input.period)}* salió del grupo: *${money(input.total)}* entraron como ingreso en la cuenta personal de ${safeInline(input.recipientName, 'la administración')}.`,
        lines.join('\n'),
    ].join('\n\n');
}
