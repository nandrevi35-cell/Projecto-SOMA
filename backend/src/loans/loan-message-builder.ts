// Construye el texto de WhatsApp del "plan de pago" que se envía al miembro cuando se
// genera un préstamo a su nombre. Función pura (sin DB ni envío) para poder testearla
// aislada -- ver loan-message-builder.spec.ts. El detalle financiero es exacto; solo el
// saludo/cierre varían por `seed` para no sonar idéntico entre un préstamo y otro.

const GREETINGS = [
    '¡Hola {name}! 👋 Se registró tu préstamo en SOMA. Este es tu plan de pago:',
    'Hola {name}, te escribimos de SOMA 💼 Tu préstamo quedó registrado. Aquí está tu plan de pago:',
    'Saludos {name} ✨ Confirmamos tu préstamo en SOMA. Te compartimos el detalle de tus cuotas:',
    '¡Hola {name}! Tu préstamo ya está activo en SOMA 📈 Este es el detalle de tus pagos:',
];

const CLOSINGS = [
    'Recuerda reportar cada pago a la administración una vez realizado. ¡Gracias! 🙌',
    'No olvides avisar a la administración cuando realices cada pago. ¡Un saludo! 🤝',
    'Cualquier duda sobre tu plan, estamos a las órdenes. ¡Gracias por tu compromiso! ✨',
    'Por favor confirma cada pago con la administración al realizarlo. ¡Saludos! ✅',
];

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const pick = <T,>(arr: T[], seed: number): T => arr[((seed % arr.length) + arr.length) % arr.length];
const money = (n: number): string => `$${(Number(n) || 0).toFixed(2)}`;
const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const periodLabel = (period: string): string => {
    const [y, m] = (period || '').split('-');
    const idx = parseInt(m, 10) - 1;
    return `${MESES[idx] ?? m} ${y}`;
};

// Todas las cuotas de un préstamo vencen el día 15 del mes de su período (ver
// createLoan / ecuadorEndOfDayUTC). Derivamos el "15/MM" del período en vez de parsear
// due_date, que al estar guardado como fin-de-día-15 en UTC puede caer al día 16 al
// leerlo como UTC (off-by-one de zona horaria).
const dueLabel = (period: string): string => {
    const m = (period || '').split('-')[1] || '';
    return `15/${m}`;
};

export interface LoanPlanInstallment {
    period: string;    // 'YYYY-MM'
    dueDate?: string | Date;
    capital: number;
    interest: number;
}

export interface LoanPlanData {
    firstName: string;
    amount: number;         // monto otorgado (original)
    interestRate: number;   // % mensual
    termMonths: number;
    installments: LoanPlanInstallment[]; // ordenadas por período ascendente
    seed?: number;
}

export function buildLoanPlanMessage(data: LoanPlanData): string {
    const seed = data.seed ?? 0;
    const name = (data.firstName || 'Usuario').trim();
    const rows = [...data.installments].sort((a, b) => a.period.localeCompare(b.period));

    const totalCapital = round2(rows.reduce((s, r) => s + (Number(r.capital) || 0), 0));
    const totalInterest = round2(rows.reduce((s, r) => s + (Number(r.interest) || 0), 0));
    const totalToPay = round2(totalCapital + totalInterest);

    const first = rows[0];
    const capitalPerMonth = round2(first ? Number(first.capital) : 0);
    const interestPerMonth = round2(first ? Number(first.interest) : 0);
    const cuotaMensual = round2(capitalPerMonth + interestPerMonth);

    const greeting = pick(GREETINGS, seed).replace('{name}', name);
    const closing = pick(CLOSINGS, seed);

    // Préstamo de UNA sola cuota (pago único): el "resumen de pago" (cuota mensual =
    // total), el calendario y el "desde/hasta" repetirían el mismo número tres veces y
    // confunden. Se colapsa en un detalle + un único pago con su fecha límite. Para 2+
    // cuotas se mantiene el formato completo con calendario (ver abajo).
    if (rows.length === 1) {
        const [yy, mm] = (first.period || '').split('-');
        const detalleUnico = [
            '📋 *Detalle del préstamo*',
            `• Monto otorgado: ${money(data.amount)}`,
            `• Interés: ${Number(data.interestRate)}% mensual (${money(interestPerMonth)})`,
            '• Plazo: 1 mes (pago único)',
        ].join('\n');
        const pagoUnico = [
            '💵 *Tu pago*',
            `• A pagar: ${money(cuotaMensual)} (capital ${money(capitalPerMonth)} + interés ${money(interestPerMonth)})`,
            `• Fecha límite: ${first.dueDate ? new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil' }).format(new Date(first.dueDate)) : `15/${mm}/${yy}`} (${periodLabel(first.period)})`,
        ].join('\n');
        return [greeting, detalleUnico, pagoUnico, closing].join('\n\n').trim();
    }

    // ¿Todas las cuotas son iguales? (un préstamo recién creado sí; uno reestructurado
    // podría variar). Si varían, la línea "Cuota mensual" apunta al calendario.
    const uniform = rows.every(r => round2(Number(r.capital) + Number(r.interest)) === cuotaMensual);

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
            ? `• Cuota mensual: ${money(cuotaMensual)}\n   ↳ Capital ${money(capitalPerMonth)} + Interés ${money(interestPerMonth)}`
            : '• Cuota mensual: variable (ver calendario)',
        `• Total de intereses: ${money(totalInterest)}`,
        `• Total a pagar: ${money(totalToPay)}`,
    ].join('\n');

    const calendarLines = rows.map((r, i) => {
        const cuota = round2(Number(r.capital) + Number(r.interest));
        return `${i + 1}. ${periodLabel(r.period)} — vence ${r.dueDate ? new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil' }).format(new Date(r.dueDate)) : dueLabel(r.period)} — ${money(cuota)}`;
    });
    const rango = rows.length > 0
        ? `\nPagas desde ${periodLabel(rows[0].period)} hasta ${periodLabel(rows[rows.length - 1].period)}. Cada cuota vence el día 15.`
        : '';
    const calendario = ['🗓️ *Calendario de cuotas*', ...calendarLines].join('\n') + rango;

    return [greeting, detalle, resumen, calendario, closing].join('\n\n').trim();
}
