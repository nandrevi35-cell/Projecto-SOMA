import { roundMoney } from '../common/money';
// Construye el texto de WhatsApp del "plan de pago" que se envía al miembro cuando se
// genera un préstamo a su nombre. El resumen es breve; planes largos se consultan en SOMA.
import { ecDate, money, noticeGreeting, readByOther, safeInline, title, type NoticeReader } from '../messaging/message-catalog';

const GREETINGS = [
    'Hola, {name}. Tu préstamo quedó registrado.',
    '{name}, este es el resumen de tu préstamo registrado.',
];

// Cierre según quién lee (el socio o quien recibe sus avisos) y si es un pago único.
const closingText = (other: boolean, single: boolean): string =>
    `Revisa ${other ? 'el' : 'tu'} plan en SOMA y envía el comprobante ${single ? 'cuando' : 'cada vez que'} ${other ? 'pague' : 'pagues'}. Si una condición no coincide, responde a este mensaje.`;

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const pick = <T,>(arr: T[], seed: number): T => arr[((seed % arr.length) + arr.length) % arr.length];
const round2 = (n: number): number => roundMoney(Number(n) || 0);

const periodLabel = (period: string): string => {
    const [y, m] = (period || '').split('-');
    const idx = parseInt(m, 10) - 1;
    return `${MESES[idx] ?? m} ${y}`;
};

// Fecha límite de una cuota en hora de Ecuador (dd/mm/aaaa). Sin due_date (llamadas
// antiguas) cae al día 15 del período, el día de pago por defecto de los préstamos.
const dueText = (r: { period: string; dueDate?: string | Date }): string => {
    if (r.dueDate) return ecDate(r.dueDate);
    const [y, m] = (r.period || '').split('-');
    return `15/${m}/${y}`;
};

export interface LoanPlanInstallment {
    period: string;    // 'YYYY-MM'
    dueDate?: string | Date;
    capital: number;
    interest: number;
}

export interface LoanPlanData extends NoticeReader {
    firstName: string;
    amount: number;         // monto otorgado (original)
    interestRate: number;   // % mensual
    termMonths: number;
    installments: LoanPlanInstallment[]; // ordenadas por período ascendente
    seed?: number;
    groupSlug?: string;
}

export function buildLoanPlanMessage(data: LoanPlanData): string {
    const seed = data.seed ?? 0;
    const name = safeInline(data.firstName, 'socio');
    const rows = [...data.installments].sort((a, b) => a.period.localeCompare(b.period));

    const totalCapital = round2(rows.reduce((s, r) => s + (Number(r.capital) || 0), 0));
    const totalInterest = round2(rows.reduce((s, r) => s + (Number(r.interest) || 0), 0));
    const totalToPay = round2(totalCapital + totalInterest);

    const first = rows[0];
    const capitalPerMonth = round2(first ? Number(first.capital) : 0);
    const interestPerMonth = round2(first ? Number(first.interest) : 0);
    const cuotaMensual = round2(capitalPerMonth + interestPerMonth);

    // Si lo lee el jefe de familia o el responsable de SOMA, se le dice por quién se le escribe.
    const greeting = readByOther(data)
        ? `${noticeGreeting(data)} Su préstamo quedó registrado.`
        : pick(GREETINGS, seed).replace('{name}', name);
    const other = readByOther(data);
    const closingBase = closingText(other, rows.length === 1);
    const closing = data.groupSlug
        ? `${closingBase}\nhttps://bancasoma.online/groups/${encodeURIComponent(data.groupSlug)}`
        : closingBase;

    // Préstamo de UNA sola cuota (pago único): el "resumen de pago" (cuota mensual =
    // total), el calendario y el "desde/hasta" repetirían el mismo número tres veces y
    // confunden. Se colapsa en un detalle + un único pago con su fecha límite. Para 2+
    // cuotas se mantiene el formato completo con calendario (ver abajo).
    if (rows.length === 1) {
        const detalleUnico = [
            '📋 *Detalle del préstamo*',
            `• Monto otorgado: ${money(data.amount)}`,
            `• Interés: ${Number(data.interestRate)}% mensual (${money(interestPerMonth)})`,
            '• Plazo: 1 mes (pago único)',
        ].join('\n');
        const pagoUnico = [
            other ? '💵 *El pago*' : '💵 *Tu pago*',
            `• A pagar: ${money(cuotaMensual)} (${money(capitalPerMonth)} de lo prestado + ${money(interestPerMonth)} de interés)`,
            `• Fecha límite: ${dueText(first)}`,
        ].join('\n');
        return [title('Préstamo registrado'), greeting, detalleUnico, pagoUnico, closing].join('\n\n').trim();
    }

    // ¿Todas las cuotas son iguales? (un préstamo recién creado sí; uno reestructurado
    // podría variar). Si varían, la línea "Cuota mensual" apunta al calendario.
    const uniform = rows.every(r => round2(Number(r.capital) + Number(r.interest)) === cuotaMensual);
    // El capital se reparte en centavos y la última cuota absorbe el redondeo (100 / 3 ->
    // 33.33, 33.33, 33.34): eso no es una cuota "variable", se dice tal cual.
    const last = rows[rows.length - 1];
    const lastCuota = last ? round2(Number(last.capital) + Number(last.interest)) : cuotaMensual;
    const centsAdjustedLast = !uniform && rows.length > 1
        && rows.slice(0, -1).every(r => round2(Number(r.capital) + Number(r.interest)) === cuotaMensual)
        && Math.abs(lastCuota - cuotaMensual) < 0.1;

    const plural = data.termMonths === 1 ? 'mes' : 'meses';

    const detalle = [
        '📋 *Detalle del préstamo*',
        `• Monto otorgado: ${money(data.amount)}`,
        `• Interés: ${Number(data.interestRate)}% mensual (${money(interestPerMonth)}/mes)`,
        `• Plazo: ${data.termMonths} ${plural}`,
    ].join('\n');

    const resumen = [
        '💵 *Resumen de pago*',
        uniform
            ? `• Cuota mensual: ${money(cuotaMensual)}\n   ↳ ${money(capitalPerMonth)} de lo prestado + ${money(interestPerMonth)} de interés`
            : centsAdjustedLast
                ? `• Cuota mensual: ${money(cuotaMensual)} (la última, ${money(lastCuota)}, ajusta los centavos)\n   ↳ ${money(capitalPerMonth)} de lo prestado + ${money(interestPerMonth)} de interés`
                : '• Cuota mensual: variable (ver calendario)',
        `• Total de intereses: ${money(totalInterest)}`,
        `• Total a pagar: ${money(totalToPay)}`,
    ].join('\n');

    const calendarRows = rows.length > 4 ? [rows[0], rows[1], rows[rows.length - 1]] : rows;
    const calendarLines = calendarRows.map((r) => {
        const i = rows.indexOf(r);
        const cuota = round2(Number(r.capital) + Number(r.interest));
        return `${i + 1}. ${periodLabel(r.period)} — vence el ${dueText(r)} — ${money(cuota)}`;
    });
    // El día de pago se toma de las fechas reales: es configurable por grupo, así que
    // "el día 15" fijo podía ser falso.
    const days = [...new Set(rows.map(r => dueText(r).slice(0, 2)))];
    const rango = rows.length > 0
        ? `\nLas cuotas van desde ${periodLabel(rows[0].period)} hasta ${periodLabel(rows[rows.length - 1].period)}.` +
            (days.length === 1 ? ` Cada cuota vence el día ${Number(days[0])} del mes.` : '')
        : '';
    const omitted = rows.length > 4 ? `\n… y ${rows.length - 3} cuotas intermedias. El calendario completo está en SOMA.` : '';
    const calendario = ['🗓️ *Calendario de cuotas*', ...calendarLines].join('\n') + omitted + rango;

    return [title('Préstamo registrado'), greeting, detalle, resumen, calendario, closing].join('\n\n').trim();
}
