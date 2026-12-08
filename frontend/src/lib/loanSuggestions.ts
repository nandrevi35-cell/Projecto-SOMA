// Sugerencias de préstamo: camino al 65 % (docs/sugerencias-de-prestamo.md). Tipos de lo que
// devuelve el backend y la lógica pura de las pantallas (textos y geometría de los gráficos).
// Los cálculos de dinero los hace el backend con la misma fórmula del cierre: aquí no se recalcula.

export type ExclusionReason = 'suspended' | 'closed' | 'no_rate' | 'overdue' | 'failed_months' | 'active_loan' | 'pending_request' | 'no_term';

export type OfferStatus = 'asked' | 'accepted' | 'declined' | 'expired' | 'failed';

/** La propuesta de la ronda de este mes (panel del admin). */
export interface RoundOffer {
    status: OfferStatus;
    askedAt: string;
    expiresAt: string;
    closedAt: string | null;
    chosenOption: number | null;
    options: SuggestedOption[];
    note: string | null;
}

export interface SuggestedOption {
    amount: number;
    termMonths: number;
    interest: number;
    monthly: number;
    reachesGoal: boolean;
}

export interface MemberGoal {
    userId: string;
    fullName: string;
    firstName: string;
    status: string;
    attributed: number;
    ownPaid: number;
    ownPending: number;
    goal: number;
    gap: number;
    reaches: boolean;
    excluded: ExclusionReason | null;
    suggested: boolean;
    noCash: boolean;
    /** Puesto en la fila de propuestas; null si no entra. */
    rank: number | null;
    options: SuggestedOption[];
    payoutIfReach: number | null;
    payoutIfNot: number | null;
    monthIndex: number;
}

/** Lo que ve el socio: las opciones solo vienen cuando tiene la propuesta abierta. */
export interface MemberGoalOwn extends MemberGoal {
    offer: { expiresAt: string } | null;
}

export interface AdminMemberGoal extends MemberGoal {
    offer: RoundOffer | null;
}

export interface MemberGoalView {
    available: boolean;
    thresholdPercent: number;
    interestRate: number;
    member: MemberGoalOwn | null;
}

export interface CashPoint {
    monthIndex: number;
    kind: 'actual' | 'today' | 'projected';
    base: number | null;
    withSuggestions: number | null;
}

export interface GroupGoalView {
    groupId: string;
    cycleYear: number;
    available: boolean;
    reason: string | null;
    monthIndex: number;
    interestRate: number;
    thresholdPercent: number | null;
    marginPercent: number | null;
    collectionRate: number;
    pace: { amount: number; termMonths: number; source: 'cycle' | 'previous_cycle' | 'none' } | null;
    totals: {
        members: number;
        short: number;
        suggested: number;
        excluded: number;
        noCash: number;
        suggestedAmount: number;
        lendableNow: number;
        atRisk: number;
    };
    members: AdminMemberGoal[];
    cash: CashPoint[];
    config: { enabled: boolean; test: boolean; since: string | null };
    round: {
        period: string | null;
        mode: 'live' | 'test';
        open: { userId: string; fullName: string; expiresAt: string } | null;
        next: { userId: string; fullName: string | null } | null;
        counts: { asked: number; accepted: number; declined: number; expired: number };
    };
}

export const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** Por qué no se le sugiere un préstamo, en palabras del socio (o del admin). */
export function exclusionText(reason: ExclusionReason | null, audience: 'member' | 'admin'): string | null {
    const member: Record<ExclusionReason, string> = {
        overdue: 'Primero ponte al día con tus pagos: con algo vencido no te sugerimos un préstamo.',
        failed_months: 'Tienes meses con atraso este año, así que no te sugerimos un préstamo.',
        active_loan: 'Cuando termines de pagar tu préstamo actual, podremos proponerte otro.',
        pending_request: 'Ya tienes una solicitud de préstamo en revisión.',
        no_term: 'Tus próximos meses ya tienen cuotas de otro préstamo.',
        closed: 'Este año ya no quedan meses para préstamos.',
        no_rate: 'El grupo no cobra interés en sus préstamos.',
        suspended: 'Tu cuenta en este grupo está suspendida.',
    };
    const admin: Record<ExclusionReason, string> = {
        overdue: 'Tiene algo vencido',
        failed_months: 'Tiene meses con atraso',
        active_loan: 'Tiene un préstamo vigente',
        pending_request: 'Ya pidió un préstamo',
        no_term: 'Sus meses ya tienen cuotas',
        closed: 'Ya no hay meses',
        no_rate: 'El grupo no cobra interés',
        suspended: 'Suspendido',
    };
    if (!reason) return null;
    return audience === 'member' ? member[reason] : admin[reason];
}

/** Estado corto de un socio para la lista del admin (incluye cómo va su propuesta de este mes). */
export function memberGoalStatus(m: MemberGoal & { offer?: RoundOffer | null }, nextUserId?: string | null): { label: string; tone: 'ok' | 'gap' | 'off' | 'wait' } {
    if (m.reaches) return { label: 'Llega', tone: 'ok' };
    const offer = m.offer;
    if (offer?.status === 'asked') return { label: 'Le estamos preguntando', tone: 'wait' };
    if (offer?.status === 'accepted') return { label: offer.chosenOption ? `Aceptó la opción ${offer.chosenOption}` : 'Pidió el préstamo', tone: 'ok' };
    if (offer?.status === 'declined') return { label: 'Dijo que no', tone: 'off' };
    if (offer?.status === 'expired') return { label: 'No respondió', tone: 'off' };
    if (offer?.status === 'failed') return { label: offer.note ?? 'No se pudo registrar', tone: 'off' };
    if (m.excluded) return { label: exclusionText(m.excluded, 'admin') ?? 'Sin sugerencia', tone: 'off' };
    if (nextUserId && m.userId === nextUserId) return { label: 'Sigue en la fila', tone: 'gap' };
    if (m.rank != null) return { label: `En la fila (#${m.rank})`, tone: 'gap' };
    return { label: 'Le falta', tone: 'gap' };
}

/** Fecha y hora cortas de Ecuador: «14/06 10:30». */
let shortFmt: Intl.DateTimeFormat | null = null;
export function ecShortDateTime(iso: string): string {
    shortFmt ??= new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const parts = Object.fromEntries(shortFmt.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
    return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}`;
}

/** «$150 a 2 meses» / «$300 a 1 mes». */
export function optionTitle(o: SuggestedOption): string {
    const amount = `$${Math.round(o.amount).toLocaleString('en-US')}`;
    return `${amount} a ${o.termMonths} ${o.termMonths === 1 ? 'mes' : 'meses'}`;
}

/** Monto estimado, en dólares enteros: «unos $31». */
export function about(value: number | null | undefined): string {
    return `$${Math.round(Number(value) || 0).toLocaleString('en-US')}`;
}

/**
 * Barra del socio: pagado y por pagar frente a la meta, en % del largo. La meta queda al 100 %
 * (o antes, si ya la pasó: entonces la barra llega al final y la marca queda donde corresponde).
 */
export function goalBar(m: Pick<MemberGoal, 'ownPaid' | 'ownPending' | 'goal'>): { paid: number; pending: number; marker: number } {
    const own = Math.max(0, m.ownPaid) + Math.max(0, m.ownPending);
    const scale = Math.max(m.goal, own, 0.01);
    const pct = (v: number) => Math.round((Math.max(0, v) / scale) * 1000) / 10;
    return { paid: pct(m.ownPaid), pending: pct(m.ownPending), marker: pct(m.goal) };
}

/** Escala común de las barras del admin: la mayor meta o el mayor interés propio del grupo. */
export function groupScale(members: Array<Pick<MemberGoal, 'ownPaid' | 'ownPending' | 'goal'>>): number {
    return Math.max(0.01, ...members.map((m) => Math.max(m.goal, m.ownPaid + m.ownPending)));
}

/** Socios en el orden del panel: primero a quienes les falta (más falta primero), luego los que llegan. */
export function sortMembers<T extends MemberGoal>(members: T[]): T[] {
    const rank = (m: T) => (m.reaches ? 2 : m.excluded ? 1 : 0);
    return [...members].sort((a, b) => rank(a) - rank(b) || b.gap - a.gap || a.fullName.localeCompare(b.fullName, 'es'));
}

// ── Gráfico de la caja ───────────────────────────────────────────────────────────────────

export interface CashChart {
    yMax: number;
    ticks: number[];
    x: (monthIndex: number) => number;
    y: (value: number) => number;
    /** Tramo real (meses pasados y hoy), tramo proyectado al ritmo de hoy y con sugerencias. */
    actualPath: string;
    projectedPath: string;
    suggestionsPath: string;
    last: { base: number | null; withSuggestions: number | null };
}

const niceStep = (max: number): number => {
    const raw = max / 3;
    const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
    const n = raw / pow;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
};

/**
 * Geometría del gráfico «Cuánto podrá prestar el grupo». Una sola escala en dólares; los
 * negativos se dibujan en 0 (el eje empieza en 0). Último punto de cada línea: antes del cierre.
 */
export function cashChart(points: CashPoint[], box: { left: number; right: number; top: number; bottom: number }): CashChart {
    const values = points.flatMap((p) => [p.base, p.withSuggestions]).filter((v): v is number => v != null);
    const step = niceStep(Math.max(1, ...values));
    const yMax = Math.max(step, Math.ceil(Math.max(1, ...values) / step) * step);
    const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);
    const x = (m: number) => box.left + (m * (box.right - box.left)) / 11;
    const y = (v: number) => box.bottom - (Math.max(0, v) / yMax) * (box.bottom - box.top);
    const path = (list: Array<{ m: number; v: number }>) => list.map((p, i) => `${i ? 'L' : 'M'}${x(p.m).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    const sorted = [...points].sort((a, b) => a.monthIndex - b.monthIndex);
    const today = sorted.find((p) => p.kind === 'today');
    const actual = sorted.filter((p) => p.kind !== 'projected' && p.base != null).map((p) => ({ m: p.monthIndex, v: p.base as number }));
    const projectedBase = sorted.filter((p) => p.kind === 'projected' && p.base != null).map((p) => ({ m: p.monthIndex, v: p.base as number }));
    const projectedSug = sorted.filter((p) => p.kind === 'projected' && p.withSuggestions != null).map((p) => ({ m: p.monthIndex, v: p.withSuggestions as number }));
    const anchor = today?.base != null ? [{ m: today.monthIndex, v: today.base }] : [];
    const lastProjected = sorted.filter((p) => p.kind === 'projected').at(-1);
    return {
        yMax,
        ticks,
        x,
        y,
        actualPath: path(actual),
        projectedPath: projectedBase.length ? path([...anchor, ...projectedBase]) : '',
        suggestionsPath: projectedSug.length ? path([...anchor, ...projectedSug]) : '',
        last: { base: lastProjected?.base ?? null, withSuggestions: lastProjected?.withSuggestions ?? null },
    };
}

/** El mes más cercano a una posición horizontal del gráfico (para la línea guía al pasar el dedo). */
export function nearestMonth(px: number, box: { left: number; right: number }): number {
    const m = Math.round(((px - box.left) * 11) / (box.right - box.left));
    return Math.max(0, Math.min(11, m));
}
