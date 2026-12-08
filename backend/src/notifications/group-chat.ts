// Mensajes al chat del grupo de WhatsApp (docs/mensajes-al-grupo.md): reglas puras, sin base de datos.
import { roundMoney } from '../common/money';
import { money, payToLine, safeInline, title, type PayTo } from '../messaging/message-catalog';

export interface GroupChatConfig {
    enabled: boolean;
    /** En prueba, cada mensaje le llega al administrador por privado en vez de al grupo. */
    test: boolean;
    /** Desde cuándo se avisan los préstamos y actividades nuevos (ISO). Cambia al encender o al pasar a real. */
    since: string | null;
}

export function groupChatConfig(config: { groupChat?: unknown } | null | undefined): GroupChatConfig {
    const raw = (config?.groupChat ?? {}) as { enabled?: unknown; test?: unknown; since?: unknown };
    return {
        enabled: raw.enabled === true,
        test: raw.test !== false,
        since: typeof raw.since === 'string' && !Number.isNaN(Date.parse(raw.since)) ? raw.since : null,
    };
}

export const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const pad = (n: number) => String(n).padStart(2, '0');

/** Día de pago efectivo del mes (el 31 en febrero es el 28/29), como `groupDueDate`. */
export function dueDayOf(year: number, month0: number, payDay: number): number {
    const last = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
    return Math.min(Math.max(1, Math.trunc(payDay) || 1), last);
}

/** Día (YYYY-MM-DD de Ecuador) del resumen del mes: el día siguiente al vencimiento. */
export function summaryDate(year: number, month0: number, payDay: number): string {
    const d = new Date(Date.UTC(year, month0, dueDayOf(year, month0, payDay) + 1));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/**
 * Días de gracia: si la cola llegó a su tope diario y los mensajes privados pasaron al día
 * siguiente, el saludo o el resumen salen después, como mucho 2 días tarde (nunca dos veces).
 */
export const LATE_DAYS = 2;

const addDays = (ymd: string, days: number): string => {
    const d = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)) + days));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/** El mes del ciclo cuyo resumen toca hoy (o hace hasta LATE_DAYS días), o null. */
export function summaryMonthFor(today: string, cycleYear: number, payDay: number): { year: number; month0: number } | null {
    for (let month0 = 11; month0 >= 0; month0--) {
        const date = summaryDate(cycleYear, month0, payDay);
        if (date <= today && today <= addDays(date, LATE_DAYS)) return { year: cycleYear, month0 };
    }
    return null;
}

/** El mes del ciclo que empieza hoy (o hace hasta LATE_DAYS días), o null. */
export function monthStartFor(today: string, cycleYear: number): { year: number; month0: number } | null {
    const [y, m, d] = today.split('-').map(Number);
    return y === cycleYear && d <= 1 + LATE_DAYS ? { year: y, month0: m - 1 } : null;
}

/**
 * Instante UTC (sin zona, como guardan `vouchers.date` y `loans.created_at`) de las 00:00 de
 * Ecuador de ese día. Ecuador no tiene horario de verano: siempre UTC−5.
 */
export const ecuadorMidnightUtc = (ymd: string): string => `${ymd} 05:00:00`;

/** Lo cobrado por concepto, sin gestión. `amount` incluye la multa; `fine` es su parte de multa. */
export interface CollectedRow { type: string; amount: number | string; fine: number | string }
export interface CollectedLine { label: string; amount: number }

const CONCEPTS: Array<{ label: string; types: string[] }> = [
    { label: 'Cuotas mensuales', types: ['fee'] },
    { label: 'Agasajo', types: ['agasajo'] },
    { label: 'Préstamos devueltos', types: ['loan_capital', 'loan_payment'] },
    { label: 'Intereses de préstamos', types: ['loan_interest'] },
    { label: 'Actividades', types: ['extra_activity'] },
    { label: 'Ahorro extra', types: ['extra_savings'] },
];

export function collectedByConcept(rows: CollectedRow[]): { lines: CollectedLine[]; total: number } {
    const totals = new Map<string, number>();
    let fines = 0;
    for (const row of rows) {
        if (row.type === 'adminFee') continue;
        const amount = Number(row.amount) || 0;
        const fine = Number(row.fine) || 0;
        if (row.type === 'fine') { fines += amount; continue; }
        fines += fine;
        const concept = CONCEPTS.find((c) => c.types.includes(row.type));
        const label = concept?.label ?? 'Otros';
        totals.set(label, (totals.get(label) ?? 0) + amount - fine);
    }
    const lines: CollectedLine[] = [...CONCEPTS.map((c) => c.label), 'Otros']
        .map((label) => ({ label, amount: roundMoney(totals.get(label) ?? 0) }))
        .filter((line) => line.amount > 0);
    if (roundMoney(fines) > 0) lines.push({ label: 'Multas', amount: roundMoney(fines) });
    return { lines, total: roundMoney(lines.reduce((sum, line) => sum + line.amount, 0)) };
}

export interface NamedAmount { name: string; amount: number }
export interface Defaulter { name: string; count: number; limit: number }

const name = (value: string) => `*${safeInline(value, 'Un socio')}*`;

/** Envuelve el mensaje cuando el grupo está en prueba (le llega al administrador). */
export function testWrap(text: string): string {
    return `🧪 *Prueba: en el grupo de WhatsApp saldría esto*\n\n${text}`;
}

const MONTH_GREETINGS = [
    '¡Arrancamos un nuevo mes juntos! Que estos días vengan con salud, trabajo y buenas noticias para todos.',
    '¡Feliz inicio de mes! Que sea un mes de bendiciones, de metas cumplidas y de seguir creciendo juntos.',
    '¡Comenzamos el mes con todo! Gracias por ser parte de este grupo: juntos el ahorro rinde más.',
    '¡Bienvenido un nuevo mes! Que les vaya muy bien en todo lo que emprendan estos días.',
];

/** Inicio de mes, en el chat del grupo, después de los mensajes privados a cada socio. */
export function buildGroupMonthStartMessage(input: {
    month0: number;
    /** Primer mes del ciclo (enero): bienvenida del ciclo. */
    firstOfCycle: boolean;
    /** Cada socio ya recibió por privado sus valores (recordatorio o bienvenida). */
    membersNotified: boolean;
    /** Con la bienvenida llegó el PDF con la ficha y el reglamento. */
    rulesSent: boolean;
    dueDay: number;
    /** Cuenta del grupo para pagar, si está registrada. */
    payTo?: PayTo | null;
}): string {
    const month = MONTHS_ES[input.month0];
    const account = payToLine(input.payTo);
    if (input.firstOfCycle) {
        return [
            title('¡Bienvenidos al nuevo ciclo!'),
            '¡Hola a todos! 🎉 Empezamos un nuevo ciclo de ahorro y nos alegra mucho tenerlos aquí. Espero que todo vaya muy bien en sus casas y que este año venga lleno de salud y de metas cumplidas.',
            input.membersNotified
                ? `Cada uno ya recibió por privado lo que tiene pendiente${input.rulesSent ? ' y las reglas del grupo' : ''}. Si a alguien no le llegó, que me escriba por aquí.`
                : 'Pronto cada uno recibirá por privado lo que tiene pendiente.',
            `Recuerden: los pagos vencen el *${input.dueDay} de ${month}*. Para pagar, transfieran y envíen la foto del comprobante a este número.`,
            account,
            '¡Vamos con todo este ciclo! 💪',
        ].filter((line): line is string => !!line).join('\n\n');
    }
    return [
        title(`Inicio de ${month}`),
        `¡Hola a todos! ${MONTH_GREETINGS[input.month0 % MONTH_GREETINGS.length]}`,
        input.membersNotified
            ? 'Cada uno ya recibió por privado lo que le toca pagar este mes. Si a alguien no le llegó, que me escriba por aquí.'
            : 'En la app pueden ver lo que les toca pagar este mes.',
        `Los pagos vencen el *${input.dueDay} de ${month}*. Pagar a tiempo nos deja más dinero disponible para préstamos a todos. 🌱`,
        account,
    ].filter((line): line is string => !!line).join('\n\n');
}

const loanLine = (loan: NamedAmount) => `• ${name(loan.name)}: ${money(loan.amount)}`;

/** Resumen del día siguiente al vencimiento: lo recaudado, los préstamos, lo disponible y los atrasos. */
export function buildGroupCollectionSummaryMessage(input: {
    month0: number;
    collected: CollectedLine[];
    total: number;
    loans: NamedAmount[];
    available: number;
    defaulters: Defaulter[];
}): string {
    const month = MONTHS_ES[input.month0];
    const parts = [
        title(`Resumen de ${month}`),
        '¡Hola a todos! Ya pasó la fecha de pago de este mes. Así va la caja del grupo:',
    ];
    parts.push(input.total > 0
        ? [`💰 *Recaudado: ${money(input.total)}*`, ...input.collected.map((line) => `• ${line.label}: ${money(line.amount)}`)].join('\n')
        : '💰 *Recaudado:* todavía no hay pagos registrados en este período.');
    parts.push(input.loans.length
        ? [`🤝 *Préstamos entregados (${input.loans.length})*`, ...input.loans.map(loanLine)].join('\n')
        : '🤝 *Préstamos entregados:* ninguno en este período.');
    parts.push(`🏦 *Disponible en la caja: ${money(input.available)}*\nSi necesitas un préstamo, pídelo desde la app, en Inicio.`);
    if (input.defaulters.length) {
        parts.push([
            '⚠️ *No pagaron a tiempo este mes*',
            ...input.defaulters.map((d) => `• ${name(d.name)}: ${d.count} ${d.count === 1 ? 'mes' : 'meses'} con atraso${d.limit > 0 ? ` de ${d.limit} permitidos` : ''} en el ciclo`),
        ].join('\n'));
        parts.push('Pagar a tiempo es lo que mantiene vivo al grupo: de esas cuotas salen los préstamos que nos ayudan a todos cuando más lo necesitamos. Cada atraso deja menos dinero disponible para los demás. Contamos con todos para ponerse al día. 🙏');
    } else {
        parts.push('🎉 *¡Todos pagaron a tiempo este mes!* Gracias por su compromiso: así el grupo sigue creciendo para todos.');
    }
    return parts.join('\n\n');
}

/** Préstamos nuevos (uno o varios a la vez) y lo que queda en la caja. */
export function buildGroupLoansMessage(input: { loans: NamedAmount[]; available: number }): string {
    const one = input.loans.length === 1;
    return [
        title(one ? 'Nuevo préstamo' : 'Nuevos préstamos'),
        one
            ? `Se entregó un préstamo de *${money(input.loans[0].amount)}* a ${name(input.loans[0].name)}.`
            : ['Se entregaron estos préstamos:', ...input.loans.map(loanLine)].join('\n'),
        `🏦 *Disponible en la caja ahora: ${money(input.available)}*`,
        'Si necesitas un préstamo, pídelo desde la app, en Inicio.',
    ].join('\n\n');
}

/** Actividades nuevas financiadas con dinero de la caja. */
export function buildGroupActivityMessage(input: { activities: NamedAmount[]; available: number }): string {
    const one = input.activities.length === 1;
    const label = (a: NamedAmount) => `*${safeInline(a.name, 'Actividad')}*`;
    return [
        title(one ? 'Nueva actividad' : 'Nuevas actividades'),
        one
            ? `El grupo decidió hacer la actividad ${label(input.activities[0])} y se tomaron *${money(input.activities[0].amount)}* de la caja para financiarla. Lo que se recaude con ella vuelve a la caja.`
            : ['El grupo decidió hacer estas actividades, financiadas con dinero de la caja:', ...input.activities.map((a) => `• ${label(a)}: ${money(a.amount)}`), 'Lo que se recaude con ellas vuelve a la caja.'].join('\n'),
        `🏦 *Disponible en la caja ahora: ${money(input.available)}*`,
    ].join('\n\n');
}
