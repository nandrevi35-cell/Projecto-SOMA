import { addDays, daysCovered, interestCents, isBusinessDay } from './personal-interest';

// ------------------------------------------------------------------- planificación
/**
 * Proyección de la planificación personal, día por día y en CENTAVOS enteros.
 *
 * Parte del saldo personal REAL de hoy y aplica cada gasto o ingreso planificado en su fecha.
 * Si el interés diario está activo, cada día hábil suma el interés con la MISMA regla del cálculo
 * real (`interestCents`, el viernes cubre 3 días, los feriados alargan): así un gasto grande baja
 * el interés de los días siguientes y un ingreso lo sube.
 *
 * Reglas explícitas:
 * - Lo planificado con fecha pasada (vencido y aún sin cumplir) se aplica hoy.
 * - Dentro del mismo día, los ingresos entran antes que los gastos (el sueldo que llega el día del
 *   arriendo sí alcanza para pagarlo), y los movimientos de un día entran antes de su interés: el
 *   interés se calcula sobre el saldo al cierre, como el banco.
 * - La base del interés es el saldo personal proyectado más `extraBaseCents` (capital de grupos, si
 *   la configuración lo incluye), que se asume constante. Con base cero o negativa no hay interés.
 * - El capital de grupos NUNCA forma parte del saldo planificado: solo se usa como base del interés.
 */
export interface PlanFlow {
    id: string;
    /** `AAAA-MM-DD` planificado. */
    date: string;
    kind: 'income' | 'expense';
    cents: number;
}

export interface PlanningEvent {
    id: string;
    plannedOn: string;
    /** Día en que la proyección lo aplica: el planificado, u hoy si ya pasó. */
    appliedOn: string;
    overdue: boolean;
    kind: 'income' | 'expense';
    cents: number;
    /** Interés proyectado desde el evento anterior (o desde hoy) hasta este. */
    interestBeforeCents: number;
    balanceAfterCents: number;
}

export interface PlanningMonth {
    /** `AAAA-MM` */
    month: string;
    incomeCents: number;
    expenseCents: number;
    interestCents: number;
    endBalanceCents: number;
}

export interface PlanningProjection {
    events: PlanningEvent[];
    /** Un punto por cada día en que cambió el saldo, más el primero y el último: para el gráfico. */
    points: Array<{ date: string; balanceCents: number }>;
    months: PlanningMonth[];
    until: string;
    totalInterestCents: number;
    endBalanceCents: number;
    lowest: { date: string; balanceCents: number };
    /** Primer día en que el saldo proyectado queda bajo cero, o null si todo está cubierto. */
    firstShortfall: { date: string; balanceCents: number } | null;
}

/** Tope de días proyectados (unos 5 años): protege el bucle ante una fecha absurda. */
export const MAX_PLANNING_DAYS = 1900;

export function projectPlanning(options: {
    today: string;
    startBalanceCents: number;
    flows: PlanFlow[];
    /** Último día a proyectar; se extiende hasta el último planificado si es anterior. */
    until?: string;
    interest?: {
        annualRate: number | string;
        dayBasis: number;
        /** Primer día que falta por devengar (mañana, o la fecha de inicio si aún no empieza). */
        fromDate: string;
        extraBaseCents: number;
        holidays: ReadonlySet<string>;
    } | null;
}): PlanningProjection {
    const today = options.today.slice(0, 10);
    const maxDate = addDays(today, MAX_PLANNING_DAYS);
    const ordered = options.flows
        .map((flow) => {
            const plannedOn = flow.date.slice(0, 10);
            const appliedOn = plannedOn < today ? today : plannedOn > maxDate ? maxDate : plannedOn;
            return { ...flow, plannedOn, appliedOn, overdue: plannedOn < today, cents: Math.round(flow.cents) };
        })
        .sort((a, b) => a.appliedOn.localeCompare(b.appliedOn) || (a.kind === b.kind ? 0 : a.kind === 'income' ? -1 : 1));

    const lastFlow = ordered.at(-1)?.appliedOn ?? today;
    let until = (options.until || '').slice(0, 10) || lastFlow;
    if (until < lastFlow) until = lastFlow;
    if (until < today) until = today;
    if (until > maxDate) until = maxDate;

    const interest = options.interest ?? null;
    let balance = Math.round(options.startBalanceCents);
    let pendingInterest = 0;
    let totalInterest = 0;
    let lowest = { date: today, balanceCents: balance };
    let firstShortfall: PlanningProjection['firstShortfall'] = balance < 0 ? { date: today, balanceCents: balance } : null;
    const events: PlanningEvent[] = [];
    const points: PlanningProjection['points'] = [{ date: today, balanceCents: balance }];
    const months = new Map<string, PlanningMonth>();
    const monthOf = (day: string) => {
        const key = day.slice(0, 7);
        if (!months.has(key)) months.set(key, { month: key, incomeCents: 0, expenseCents: 0, interestCents: 0, endBalanceCents: balance });
        return months.get(key)!;
    };
    const track = (day: string) => {
        if (balance < lowest.balanceCents) lowest = { date: day, balanceCents: balance };
        if (!firstShortfall && balance < 0) firstShortfall = { date: day, balanceCents: balance };
    };

    let next = 0;
    for (let day = today; day <= until; day = addDays(day, 1)) {
        const month = monthOf(day);
        let changed = false;
        while (next < ordered.length && ordered[next].appliedOn === day) {
            const flow = ordered[next++];
            balance += flow.kind === 'income' ? flow.cents : -flow.cents;
            if (flow.kind === 'income') month.incomeCents += flow.cents; else month.expenseCents += flow.cents;
            events.push({
                id: flow.id, plannedOn: flow.plannedOn, appliedOn: flow.appliedOn, overdue: flow.overdue, kind: flow.kind, cents: flow.cents,
                interestBeforeCents: pendingInterest, balanceAfterCents: balance,
            });
            pendingInterest = 0;
            changed = true;
            track(day);
        }
        if (interest && day >= interest.fromDate.slice(0, 10) && isBusinessDay(day, interest.holidays)) {
            const earned = interestCents(balance + Math.round(interest.extraBaseCents), interest.annualRate, interest.dayBasis, daysCovered(day, interest.holidays));
            if (earned > 0) {
                balance += earned;
                pendingInterest += earned;
                totalInterest += earned;
                month.interestCents += earned;
                changed = true;
            }
        }
        month.endBalanceCents = balance;
        if (changed && day !== today) points.push({ date: day, balanceCents: balance });
        else if (changed) points[0] = { date: today, balanceCents: balance };
    }
    if (points.at(-1)!.date !== until) points.push({ date: until, balanceCents: balance });

    return { events, points, months: [...months.values()], until, totalInterestCents: totalInterest, endBalanceCents: balance, lowest, firstShortfall };
}

// ------------------------------------------------------------------- pagos por realizar
/** Siguiente vencimiento de un pago recurrente; respeta el día preferido en meses cortos (31 → 28/29/30). */
export function nextPersonalObligationDueDate(dueOn: string | Date, frequency: string, preferredDay?: number | null): string {
    const raw = dueOn instanceof Date ? dueOn.toISOString().slice(0, 10) : String(dueOn).slice(0, 10);
    const [year, month, day] = raw.split('-').map(Number);
    if (frequency === 'weekly') {
        const next = new Date(Date.UTC(year, month - 1, day + 7));
        return next.toISOString().slice(0, 10);
    }
    const targetYear = frequency === 'yearly' ? year + 1 : month === 12 ? year + 1 : year;
    const targetMonth = frequency === 'yearly' ? month : month === 12 ? 1 : month + 1;
    const requestedDay = Math.max(1, Math.min(31, Number(preferredDay || day)));
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(Math.min(requestedDay, lastDay)).padStart(2, '0')}`;
}

/**
 * Vencimientos de un pago por realizar que caen en la proyección: el actual (aunque esté vencido: se
 * debe hoy) y, si es recurrente, los siguientes desde hoy hasta `until`. Los periodos intermedios que
 * ya pasaron sin confirmarse no se repiten: confirmar un pago avanza un periodo a la vez y el actual
 * ya representa la deuda pendiente.
 */
export function paymentOccurrences(payment: { dueOn: string; frequency: string; dayOfMonth?: number | null }, today: string, until: string): string[] {
    const first = payment.dueOn.slice(0, 10);
    const result = [first];
    if (payment.frequency === 'one_time') return result;
    let day = first;
    for (let guard = 0; guard < MAX_PLANNING_DAYS; guard++) {
        day = nextPersonalObligationDueDate(day, payment.frequency, payment.dayOfMonth);
        if (day > until) break;
        if (day >= today) result.push(day);
    }
    return result;
}
