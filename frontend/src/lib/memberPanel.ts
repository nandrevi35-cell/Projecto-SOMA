import { roundMoney } from '@/utils/money';
import { CONCEPTS, fmtMoney2, type ConceptKey, type EnrichedCharge, type LiveStatus, type LoanView } from './memberFinance';

// Vistas del panel del socio (Inicio, Pagos, Préstamo, Grupo). Funciones puras sobre los
// cargos ya enriquecidos por memberFinance.enrichAll: no recalculan multas ni saldos,
// solo los ordenan y agrupan para responder "¿cuánto debo y para cuándo?", "¿qué pagué?"
// y "¿cómo va mi préstamo?". Cada número sale de un único lugar (EnrichedCharge).

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** Día calendario de Ecuador (YYYY-MM-DD) de un instante: los vencimientos se leen en hora local. */
let ecuadorDayFormatter: Intl.DateTimeFormat | null = null;
export function ecuadorDay(value: string | Date): string {
    // Un solo formateador para todos los cargos (crearlo por llamada es lo caro).
    ecuadorDayFormatter ??= new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' });
    return ecuadorDayFormatter.format(new Date(value));
}

/** "15 de diciembre" (con año si no es el del día de referencia). */
export function longDay(day: string, reference?: string): string {
    const [y, m, d] = day.split('-').map(Number);
    const sameYear = !reference || reference.slice(0, 4) === String(y);
    return `${d} de ${MONTHS[m - 1]}${sameYear ? '' : ` de ${y}`}`;
}

/** "15 nov" */
export function shortDay(day: string): string {
    const [, m, d] = day.split('-').map(Number);
    return `${d} ${MONTHS_SHORT[m - 1].toLowerCase()}`;
}

export function monthName(index: number): string {
    return MONTHS[index];
}

// ── Lo que debo ─────────────────────────────────────────────────────────────
export interface DueLine {
    id: string;
    concept: ConceptKey;
    label: string;
    color: string;
    amount: number;       // lo que hay que pagar hoy: base pendiente + multa viva
    fine: number;         // multa viva incluida en amount
    pendingBase: number;
    daysOverdue: number;
    dueDay: string;       // YYYY-MM-DD (Ecuador)
    partial: boolean;     // ya tiene un abono
    charge: EnrichedCharge;
}

export interface DueGroup {
    key: string;          // 'overdue' o el día de vencimiento
    overdue: boolean;
    dueDay: string | null;
    total: number;
    lines: DueLine[];
}

export interface DueSummary {
    overdueTotal: number;
    overdueFines: number;
    overdueCount: number;
    overdueSince: string | null;     // vencimiento más antiguo atrasado
    next: { dueDay: string; total: number; count: number } | null;  // próximo vencimiento aún no atrasado
    groups: DueGroup[];              // atrasado (si hay) y luego cada fecha próxima
    total: number;                   // todo lo pendiente (base + multas)
}

const CONCEPT_RANK: Record<ConceptKey, number> = { capital: 0, loan: 1, interest: 2, fee: 3, agasajo: 4, admin: 5, extra: 6, fine: 7 };

function toLine(c: EnrichedCharge): DueLine {
    const meta = CONCEPTS[c.conceptKey];
    return {
        id: c.id,
        concept: c.conceptKey,
        label: meta.label,
        color: meta.color,
        amount: c.totalPending,
        fine: c.fine,
        pendingBase: c.pendingBase,
        daysOverdue: c.daysOverdue,
        dueDay: ecuadorDay(c.due_date),
        partial: c.paidNum > 0,
        charge: c,
    };
}

const byDueThenConcept = (a: DueLine, b: DueLine) => a.dueDay.localeCompare(b.dueDay) || CONCEPT_RANK[a.concept] - CONCEPT_RANK[b.concept];
const sum = (values: number[]) => roundMoney(values.reduce((s, v) => s + v, 0));

export function buildDueSummary(charges: EnrichedCharge[]): DueSummary {
    const open = charges.filter((c) => c.liveStatus !== 'paid' && c.totalPending > 0).map(toLine);
    const overdue = open.filter((l) => l.charge.liveStatus === 'overdue').sort(byDueThenConcept);
    const upcoming = open.filter((l) => l.charge.liveStatus !== 'overdue').sort(byDueThenConcept);

    const groups: DueGroup[] = [];
    if (overdue.length) groups.push({ key: 'overdue', overdue: true, dueDay: null, total: sum(overdue.map((l) => l.amount)), lines: overdue });
    for (const line of upcoming) {
        let group = groups.find((g) => !g.overdue && g.dueDay === line.dueDay);
        if (!group) { group = { key: line.dueDay, overdue: false, dueDay: line.dueDay, total: 0, lines: [] }; groups.push(group); }
        group.lines.push(line);
        group.total = roundMoney(group.total + line.amount);
    }
    const firstUpcoming = groups.find((g) => !g.overdue) || null;

    return {
        overdueTotal: sum(overdue.map((l) => l.amount)),
        overdueFines: sum(overdue.map((l) => l.fine)),
        overdueCount: overdue.length,
        overdueSince: overdue[0]?.dueDay ?? null,
        next: firstUpcoming ? { dueDay: firstUpcoming.dueDay!, total: firstUpcoming.total, count: firstUpcoming.lines.length } : null,
        groups,
        total: sum(open.map((l) => l.amount)),
    };
}

// ── Pagados ─────────────────────────────────────────────────────────────────
export interface PaidLine {
    id: string;
    concept: ConceptKey;
    label: string;
    color: string;
    amount: number;      // abono a la obligación (sin multa)
    fine: number;        // multa cobrada con ese cargo
    partial: boolean;    // abono parcial: aún queda saldo
    period: string;
}

export interface PaidGroup {
    key: string;
    day: string | null;  // día en que quedó pagado; null si no se registró la fecha (abonos parciales)
    period: string;      // periodo del cargo más reciente del grupo
    total: number;       // abonos + multas cobradas
    lines: PaidLine[];
}

export function buildPaidHistory(charges: EnrichedCharge[]): PaidGroup[] {
    const groups = new Map<string, PaidGroup>();
    for (const c of charges) {
        const fine = roundMoney(Number(c.fine_amount) || 0);
        if (c.paidNum <= 0 && fine <= 0) continue;
        const day = c.paid_at ? ecuadorDay(c.paid_at) : null;
        const key = day ?? `periodo:${c.period}`;
        const meta = CONCEPTS[c.conceptKey];
        let group = groups.get(key);
        if (!group) { group = { key, day, period: c.period, total: 0, lines: [] }; groups.set(key, group); }
        group.lines.push({ id: c.id, concept: c.conceptKey, label: meta.label, color: meta.color, amount: c.paidNum, fine, partial: c.liveStatus !== 'paid', period: c.period });
        group.total = roundMoney(group.total + c.paidNum + fine);
        if (c.period > group.period) group.period = c.period;
    }
    const sortKey = (g: PaidGroup) => g.day ?? `${g.period}-00`;
    return Array.from(groups.values())
        .map((g) => ({ ...g, lines: g.lines.sort((a, b) => a.period.localeCompare(b.period) || CONCEPT_RANK[a.concept] - CONCEPT_RANK[b.concept]) }))
        .sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
}

// ── Mi año mes a mes ────────────────────────────────────────────────────────
export type MonthState = 'none' | 'paid' | 'partial' | 'overdue' | 'upcoming';

export interface MonthCell {
    index: number;       // 0..11
    period: string;      // YYYY-MM
    state: MonthState;
    total: number;       // emitido ese mes (base)
    paid: number;
    pending: number;     // base + multa viva aún abierta
    charges: EnrichedCharge[];
}

const RANK: Record<LiveStatus, number> = { overdue: 3, partial: 2, pending: 1, paid: 0 };

export function buildYearMonths(charges: EnrichedCharge[], year: number): MonthCell[] {
    return Array.from({ length: 12 }, (_, index) => {
        const period = `${year}-${String(index + 1).padStart(2, '0')}`;
        const mine = charges.filter((c) => c.period === period);
        let state: MonthState = 'none';
        if (mine.length) {
            const worst = mine.reduce<LiveStatus>((w, c) => (RANK[c.liveStatus] > RANK[w] ? c.liveStatus : w), 'paid');
            state = worst === 'pending' ? 'upcoming' : worst;
        }
        return {
            index,
            period,
            state,
            total: sum(mine.map((c) => c.amountNum)),
            paid: sum(mine.map((c) => c.paidNum)),
            pending: sum(mine.filter((c) => c.liveStatus !== 'paid').map((c) => c.totalPending)),
            charges: mine,
        };
    });
}

// ── Préstamo ────────────────────────────────────────────────────────────────
export interface LoanSummary {
    capitalLeft: number;          // capital aún no devuelto
    interestLeft: number;         // interés de cuotas aún no pagadas (sin multa)
    installmentsLeft: number;     // cuotas que no están pagadas por completo
    overdueInstallments: number;
    nextInstallment: LoanView['installments'][number] | null;  // la más antigua sin pagar
}

export function summarizeLoan(loan: LoanView): LoanSummary {
    const open = loan.installments.filter((i) => i.status !== 'paid');
    return {
        capitalLeft: roundMoney(loan.capitalTotal - loan.capitalPaid),
        interestLeft: roundMoney(loan.interestTotal - loan.interestPaid),
        installmentsLeft: open.length,
        overdueInstallments: open.filter((i) => i.status === 'overdue').length,
        nextInstallment: open[0] ?? null,
    };
}

// ── Reglas del grupo en palabras ────────────────────────────────────────────
export interface GroupRule {
    key: string;
    badge: string;     // "$20", "5 %"
    title: string;
    text: string;
}

const pct = (v: unknown) => {
    const n = Number(v) || 0;
    return `${String(roundMoney(n)).replace('.', ',')} %`;
};
const money = (v: unknown) => {
    const n = roundMoney(Number(v) || 0);
    return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2).replace('.', ',')}`;
};

/** Cómo se cobra la multa de un módulo, en una frase. `base` nombra sobre qué se aplica. */
export function describeFineRule(config: any, base = 'del valor'): string {
    switch (config?.fineType) {
        case 'fixed': return `${money(config.fineAmount)} de multa si te atrasas.`;
        case 'percentage_fixed': return `${pct(config.finePercentage)} ${base}, una sola vez, si te atrasas.`;
        case 'daily_simple': return `${pct(config.fineDailyPercentage)} ${base} por cada día de atraso.`;
        case 'step_cumulative': return `${pct(config.fineInitialPercentage)} ${base} el primer día de atraso y ${pct(config.fineDailyPercentageStep)} más por cada día siguiente.`;
        default: return 'Sin multa por atraso.';
    }
}

export function buildGroupRules(config: any, failedMonthsLimit = 0): GroupRule[] {
    const rules: GroupRule[] = [];
    const fees = config?.fees;
    if (fees?.enabled) {
        const day = fees.paymentDayOfMonth ? ` hasta el día ${fees.paymentDayOfMonth} de cada mes` : ' cada mes';
        const december = fees.skipDecember === true || fees.skipDecember === 'true' ? ' En diciembre no hay cuota.' : '';
        rules.push({ key: 'fees', badge: money(fees.amount), title: 'Cuota mensual', text: `Se paga${day}.${december} Es tu ahorro y se te devuelve al cierre del ciclo. ${describeFineRule(fees)}` });
    }
    const agasajo = config?.agasajo;
    if (agasajo?.enabled) {
        const months = Number(agasajo.months) || 1;
        const until = months > 1 ? ` Tienes hasta ${MONTHS[months - 1]} para completarlo.` : '';
        rules.push({ key: 'agasajo', badge: money(agasajo.amount), title: 'Agasajo', text: `Una vez al año, también se suma a tu ahorro.${until} ${describeFineRule(agasajo)}` });
    }
    const admin = config?.adminFee;
    if (admin?.enabled) {
        rules.push({ key: 'adminFee', badge: money(admin.amount), title: 'Gestión', text: 'Cubre los gastos del grupo, cada mes. No genera multa.' });
    }
    const loans = config?.loans;
    if (loans?.enabled) {
        const max = Number(loans.maxAmount) > 0 ? ` Puedes pedir hasta ${money(loans.maxAmount)}.` : '';
        rules.push({ key: 'loans', badge: pct(loans.interestRate), title: 'Préstamos', text: `Interés mensual sobre lo prestado, pagado junto con el capital en cuotas iguales.${max} Si una cuota se atrasa: ${describeFineRule(loans, 'del interés de la cuota').replace(/^./, (c) => c.toLowerCase())} El capital no genera multa.` });
    }
    const limit = Number(failedMonthsLimit);
    if (Number.isInteger(limit) && limit > 0 && rules.length > 0) {
        // docs/meses-fallados.md: el mismo criterio que calcula el backend, dicho en simple.
        rules.push({
            key: 'failedMonths',
            badge: String(limit),
            title: 'Meses con atraso',
            text: `Si en un mes pagas la cuota o la cuota de préstamo después del vencimiento (aunque sea un día), ese mes cuenta como mes con atraso; varios atrasos del mismo mes cuentan una vez. Al sumar ${limit} ${limit === 1 ? 'mes' : 'meses'} con atraso en el año, la administración revisa la suspensión de la cuenta. Te avisamos por WhatsApp cada vez.`,
        });
    }
    return rules;
}

// ── Diseño de marca (Dic 2026): datos para las visualizaciones del panel ───────

export interface SavingsGoal {
    saved: number;    // cuotas + agasajo ya abonados (sin multas), menos lo que cubrió la gestión
    target: number;   // todo lo que el socio ahorra en el ciclo (cuotas + agasajo emitidos)
    pct: number;      // 0-100, para llenar la vasija
    /**
     * Ahorro que hoy está cubriendo gestión no pagada (docs/pago-de-gestion.md): ya se entregó a
     * la administración y vuelve cuando el socio paga esa gestión.
     */
    adminFeeCovered?: { fee: number; agasajo: number; total: number };
}

/** Cuánto lleva ahorrado frente a lo que ahorra en todo el ciclo (la vasija de Inicio). */
export function savingsGoal(charges: EnrichedCharge[]): SavingsGoal {
    const savings = charges.filter((c) => c.type === 'fee' || c.type === 'agasajo');
    const covered = charges.filter((c) => c.type === 'adminFee' && c.admin_fee_settled);
    const coveredFee = sum(covered.map((c) => Number(c.admin_fee_cover_fee) || 0));
    const coveredAgasajo = sum(covered.map((c) => Number(c.admin_fee_cover_agasajo) || 0));
    const coveredTotal = roundMoney(coveredFee + coveredAgasajo);
    const saved = Math.max(0, roundMoney(sum(savings.map((c) => c.paidNum)) - coveredTotal));
    const target = sum(savings.map((c) => c.amountNum));
    const goal: SavingsGoal = { saved, target, pct: target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0 };
    if (coveredTotal > 0) goal.adminFeeCovered = { fee: coveredFee, agasajo: coveredAgasajo, total: coveredTotal };
    return goal;
}

/**
 * Cuánto sube mañana la multa de lo que YA está atrasado. Se calcula con la misma función
 * que la multa de hoy (`enrich` = memberFinance.enrichAll ligado a la config del grupo),
 * evaluada un día después: así nunca puede contradecir la multa que se muestra.
 */
export function fineGrowthPerDay(today: EnrichedCharge[], enrichAt: (moment: Date) => EnrichedCharge[], now: Date): number {
    const overdue = new Set(today.filter((c) => c.liveStatus === 'overdue').map((c) => c.id));
    if (overdue.size === 0) return 0;
    const tomorrow = enrichAt(new Date(now.getTime() + 24 * 60 * 60 * 1000));
    const fineToday = sum(today.filter((c) => overdue.has(c.id)).map((c) => c.fine));
    const fineTomorrow = sum(tomorrow.filter((c) => overdue.has(c.id)).map((c) => c.fine));
    return Math.max(0, roundMoney(fineTomorrow - fineToday));
}

export interface FinePoint { day: number; fine: number }

/** Multa de un monto según los días de atraso (1..days), con la fórmula del grupo. */
export function fineCurve(base: number, fineAt: (base: number, days: number) => number, days = 30): FinePoint[] {
    return Array.from({ length: days }, (_, i) => ({ day: i + 1, fine: roundMoney(fineAt(base, i + 1)) }));
}

/** Días calendario de Ecuador entre hoy y un día (YYYY-MM-DD); negativo si ya pasó. */
export function daysUntil(day: string, today: string): number {
    const toUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
    return Math.round((toUtc(day) - toUtc(today)) / 86_400_000);
}

export interface CompositionPart { key: ConceptKey; label: string; color: string; amount: number }

/**
 * Lo que hay en un grupo de pagos, por concepto (base pendiente) y las multas aparte al
 * final: es la barra de «Para ponerte al día». Suma exactamente el total del grupo.
 */
export function dueComposition(lines: DueLine[]): CompositionPart[] {
    const order: ConceptKey[] = ['capital', 'loan', 'interest', 'fee', 'agasajo', 'admin', 'extra'];
    const parts: CompositionPart[] = [];
    for (const key of order) {
        const amount = sum(lines.filter((l) => l.concept === key).map((l) => l.pendingBase));
        if (amount > 0) parts.push({ key, label: CONCEPTS[key].short, color: CONCEPTS[key].color, amount });
    }
    // Multas: las vivas de cada cargo más los cargos de multa congelada (type='fine').
    const fines = sum([...lines.map((l) => l.fine), ...lines.filter((l) => l.concept === 'fine').map((l) => l.pendingBase)]);
    if (fines > 0) parts.push({ key: 'fine', label: CONCEPTS.fine.short, color: CONCEPTS.fine.color, amount: fines });
    return parts;
}

/** «cuota, gestión y préstamo»: qué conceptos trae un grupo de pagos, en palabras. */
export function conceptsInWords(lines: DueLine[]): string {
    const words: string[] = [];
    const add = (w: string) => { if (!words.includes(w)) words.push(w); };
    for (const l of [...lines].sort((a, b) => CONCEPT_RANK[a.concept] - CONCEPT_RANK[b.concept])) {
        if (l.concept === 'capital' || l.concept === 'interest' || l.concept === 'loan') add('préstamo');
        else add(CONCEPTS[l.concept].short.toLowerCase());
    }
    const ordered = [...words.filter((w) => w !== 'préstamo'), ...words.filter((w) => w === 'préstamo')];
    return ordered.length <= 1 ? ordered.join('') : `${ordered.slice(0, -1).join(', ')} y ${ordered.at(-1)}`;
}

export interface YearLegendItem { state: MonthState; label: string; months: string }

const STATE_LABEL: Record<MonthState, string> = { paid: 'Al día', partial: 'Parcial', overdue: 'Atrasado', upcoming: 'Por pagar', none: 'Sin cargos' };

/** Leyenda del reloj del año: cada estado con sus meses en tramos («Ene–Oct», «Nov»). */
export function yearLegend(months: MonthCell[]): YearLegendItem[] {
    const order: MonthState[] = ['paid', 'partial', 'overdue', 'upcoming', 'none'];
    const items: YearLegendItem[] = [];
    for (const state of order) {
        const idx = months.filter((m) => m.state === state).map((m) => m.index);
        if (!idx.length) continue;
        const ranges: string[] = [];
        let start = idx[0];
        for (let i = 1; i <= idx.length; i++) {
            if (i === idx.length || idx[i] !== idx[i - 1] + 1) {
                const end = idx[i - 1];
                ranges.push(start === end ? MONTHS_SHORT[start] : `${MONTHS_SHORT[start]}–${MONTHS_SHORT[end]}`);
                start = idx[i];
            }
        }
        items.push({ state, label: STATE_LABEL[state], months: ranges.join(', ') });
    }
    return items;
}

/**
 * Gestión ya entregada a la administración y todavía sin pagar (docs/pago-de-gestion.md): quién
 * la cubrió y qué pasa al pagarla. null si no aplica.
 */
export function adminFeeCoverNote(c: Pick<EnrichedCharge, 'type' | 'admin_fee_settled' | 'admin_fee_cover_fee' | 'admin_fee_cover_agasajo' | 'admin_fee_cover_fund'>): string | null {
    if (c.type !== 'adminFee' || !c.admin_fee_settled) return null;
    const savings = roundMoney((Number(c.admin_fee_cover_fee) || 0) + (Number(c.admin_fee_cover_agasajo) || 0));
    const fund = roundMoney(Number(c.admin_fee_cover_fund) || 0);
    if (savings > 0 && fund > 0) return `La cubrieron tu ahorro (${fmtMoney2(savings)}) y el grupo (${fmtMoney2(fund)}). Al pagarla, ese dinero vuelve.`;
    if (savings > 0) return `La cubrió tu ahorro: al pagarla, tus ${fmtMoney2(savings)} vuelven a tu ahorro.`;
    if (fund > 0) return 'La cubrió el grupo: al pagarla, el dinero vuelve a la caja.';
    return null;
}
