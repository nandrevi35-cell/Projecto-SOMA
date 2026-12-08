// Sugerencias de préstamo: camino al 65 % (docs/sugerencias-de-prestamo.md). Puro y en
// centavos. Proyecta a diciembre el interés que ganarán las bolsas de cuota y agasajo de cada
// socio (con la MISMA fórmula del cierre: computeCapitalBooks + computeCapitalCloseout), lo
// compara con el interés que paga en sus propios préstamos y, si no llega al umbral del grupo
// (65 % por defecto), le sugiere un préstamo que lo cubra, sin pasar de lo que el grupo puede
// prestar hoy. «Si llegas / si no» sale de calculateInterestDistribution, la función del cierre.

import { fromCents, toCents } from '../common/money';
import { computeCapitalBooks, freeByBucket, type ContributionRow, type VentureInput } from '../capital/capital-books';
import { planCapitalFunding, type CapitalTargets } from '../capital/capital-funding';
import { computeCapitalCloseout } from '../capital/closeout-capital';
import { calculateInterestDistribution, type InterestAttribution, type InterestParticipant } from '../charges/interest-distribution-calculator';
import type { AnnualPolicy } from '../groups/annual-policy';
import { summaryDate } from '../notifications/group-chat';

/** Margen sobre la meta: cada préstamo nuevo del grupo sube el interés atribuido de todos. */
export const SUGGESTION_MARGIN_PERCENT = 10;
/** Los montos sugeridos se redondean hacia arriba a múltiplos de $10. */
export const SUGGESTION_STEP_CENTS = 1000;
/** Monto mínimo de una sugerencia. */
export const SUGGESTION_MIN_CENTS = 1000;
/** Veces que se recalcula la meta sumando lo sugerido a todos (la meta se mueve). */
export const SUGGESTION_ITERATIONS = 3;
/** Último mes (0 = enero) en que se puede dar un préstamo: noviembre, con su cuota en diciembre. */
export const LAST_LOAN_MONTH = 10;

export type ExclusionReason =
    | 'suspended'
    | 'closed'
    | 'no_rate'
    | 'overdue'
    | 'failed_months'
    | 'active_loan'
    | 'pending_request'
    | 'no_term';

export interface SuggestionMemberInput {
    userId: string;
    fullName: string;
    firstName: string;
    status: string;
    /** Algún cargo vencido hoy (día de Ecuador). */
    overdue: boolean;
    /** Meses con atraso en el ciclo (charges/failed-months.ts). */
    failedMonths: number;
    pendingRequest: boolean;
    /** Tiene cuotas de préstamo sin pagar: no se le propone otro (decisión del 2026-12-07). */
    hasActiveLoan: boolean;
    /** Plazo máximo que puede pedir hoy (maxRequestTerm). */
    maxTerm: number;
    /** Lo que le prestaron en el ciclo: desempata la prioridad (rotación). */
    lentThisCycleCents: number;
    /** Su fila del reparto del cierre: interés propio pagado y por pagar, en dólares. */
    participant: InterestParticipant;
}

export interface Pace {
    /** Monto que el grupo presta en un mes típico. */
    amountCents: number;
    /** Plazo típico, en meses. */
    termMonths: number;
    /** Lo prestado en lo que va del mes actual. */
    lentThisMonthCents: number;
    source: 'cycle' | 'previous_cycle' | 'none';
}

export interface SuggestionInput {
    /** Mes del ciclo de hoy: 0 = enero … 11 = diciembre; −1 antes del ciclo, 12 después. */
    monthIndex: number;
    ratePercent: number;
    /** 0 = sin tope. */
    maxAmountCents: number;
    policy: AnnualPolicy;
    rewardPercent: number;
    marginPercent?: number;
    contributions: ContributionRow[];
    ventures: VentureInput[];
    /** Lo que falta cobrar de cada préstamo vigente (sin multas ni interés condonado). */
    pendingByLoan: Record<string, { capitalCents: number; interestCents: number }>;
    targets: CapitalTargets;
    /** Socios con un retiro de ahorro extra abierto: su extra no financia. */
    excludedFromExtra: string[];
    pace: Pace;
    /** Lo que el grupo puede prestar hoy: caja − solicitudes pendientes, nunca negativo. */
    lendableNowCents: number;
    members: SuggestionMemberInput[];
}

export interface LoanOption {
    amountCents: number;
    termMonths: number;
    interestCents: number;
    /** Cuota mensual (capital + interés); la última puede variar por centavos. */
    monthlyCents: number;
    /** ¿Con este préstamo llega a la meta? false = solo lo acerca (tope del grupo). */
    reachesGoal: boolean;
}

export interface MemberSuggestion {
    userId: string;
    fullName: string;
    firstName: string;
    status: string;
    /** Interés proyectado a diciembre de sus bolsas de cuota y agasajo (sin el aporte a premios). */
    attributedCents: number;
    ownPaidCents: number;
    ownPendingCents: number;
    /** ⌈atribuido × umbral⌉: lo que debe pagar de interés en sus préstamos. */
    goalCents: number;
    gapCents: number;
    reaches: boolean;
    /** Por qué no se le sugiere un préstamo (si le falta y no puede). */
    excluded: ExclusionReason | null;
    options: LoanOption[];
    /** Recibe sugerencia este mes (dentro de lo que el grupo puede prestar). */
    suggested: boolean;
    /** Le falta, puede pedir, pero este mes el grupo no tiene dinero para su préstamo. */
    noCash: boolean;
    /** Puesto en la fila de propuestas (1 = el primero a quien preguntar); null si no entra. */
    rank: number | null;
    /** Lo que recibiría en diciembre si llega con la primera opción y si no (dólares, estimado). */
    payoutIfReach: number | null;
    payoutIfNot: number | null;
}

export interface SuggestionResult {
    thresholdPercent: number;
    marginPercent: number;
    lendableNowCents: number;
    suggestedTotalCents: number;
    members: MemberSuggestion[];
    /** Préstamos sugeridos este mes (los que caben en la caja), en el orden de prioridad. */
    suggestions: Array<{ userId: string; option: LoanOption }>;
    /** Atribuido proyectado solo con los préstamos vigentes y el ritmo (sin lo sugerido), en centavos. */
    baseAttributionCents: Record<string, number>;
}

const ceilDiv = (a: number, b: number) => Math.ceil(a / b - 1e-9);

/** Interés mensual en centavos de un préstamo plano (computeLoanSplit), redondeado al centavo. */
export const monthlyInterestCents = (amountCents: number, ratePercent: number): number =>
    toCents((fromCents(amountCents) * ratePercent) / 100);

export const loanInterestCents = (amountCents: number, ratePercent: number, termMonths: number): number =>
    monthlyInterestCents(amountCents, ratePercent) * termMonths;

/**
 * Opciones para cubrir `neededCents` de interés: el plazo más largo que puede pedir (monto
 * menor) y un mes (pago único), en múltiplos de $10, dentro del máximo del grupo. Si ni con el
 * máximo alcanza en el plazo largo, se ofrece el máximo y `reachesGoal = false`.
 */
export function loanOptions(neededCents: number, gapCents: number, maxTerm: number, ratePercent: number, maxAmountCents: number): LoanOption[] {
    if (neededCents <= 0 || ratePercent <= 0 || maxTerm < 1) return [];
    const terms = [...new Set([maxTerm, 1])];
    const options: LoanOption[] = [];
    for (const termMonths of terms) {
        let amountCents = ceilDiv(neededCents * 100, ratePercent * termMonths);
        amountCents = Math.max(SUGGESTION_MIN_CENTS, ceilDiv(amountCents, SUGGESTION_STEP_CENTS) * SUGGESTION_STEP_CENTS);
        // Con el redondeo del interés al centavo, sube de $10 en $10 hasta cubrir.
        while (loanInterestCents(amountCents, ratePercent, termMonths) < neededCents) amountCents += SUGGESTION_STEP_CENTS;
        if (maxAmountCents > 0 && amountCents > maxAmountCents) {
            if (termMonths !== maxTerm) continue;
            amountCents = maxAmountCents;
        }
        const interestCents = loanInterestCents(amountCents, ratePercent, termMonths);
        options.push({
            amountCents,
            termMonths,
            interestCents,
            monthlyCents: Math.round(amountCents / termMonths) + monthlyInterestCents(amountCents, ratePercent),
            reachesGoal: interestCents >= gapCents,
        });
    }
    return options;
}

/** Préstamos esperados al ritmo del grupo, desde el mes actual hasta noviembre. */
export function paceLoans(monthIndex: number, pace: Pace): Array<{ monthIndex: number; amountCents: number; termMonths: number }> {
    const out: Array<{ monthIndex: number; amountCents: number; termMonths: number }> = [];
    if (pace.amountCents <= 0 || pace.termMonths < 1) return out;
    for (let m = Math.max(monthIndex, -1); m <= LAST_LOAN_MONTH; m++) {
        const amountCents = m === monthIndex ? Math.max(0, pace.amountCents - pace.lentThisMonthCents) : pace.amountCents;
        const termMonths = Math.min(pace.termMonths, LAST_LOAN_MONTH + 1 - m);
        if (amountCents > 0 && termMonths >= 1) out.push({ monthIndex: m, amountCents, termMonths });
    }
    return out;
}

/**
 * Interés atribuido proyectado (centavos, cuota + agasajo, ya sin el aporte a premios): los
 * préstamos vigentes cobrados completos, más los esperados al ritmo del grupo, más lo sugerido.
 * Lo sugerido cuenta como los préstamos esperados de este mes: solo lo que pase del ritmo suma.
 */
export function projectAttribution(input: SuggestionInput, suggestions: Array<{ amountCents: number; termMonths: number }>): Record<string, number> {
    const books0 = computeCapitalBooks(input.contributions, input.ventures);
    const free = freeByBucket(books0);
    const synthetic = (id: string, amountCents: number, termMonths: number): VentureInput => ({
        kind: 'loan',
        id,
        principalCents: amountCents,
        fundings: planCapitalFunding(amountCents, free, input.targets, input.excludedFromExtra).rows,
        capitalReturnedCents: amountCents,
        interestReturnedCents: loanInterestCents(amountCents, input.ratePercent, termMonths),
    });
    const ventures: VentureInput[] = input.ventures.map((venture) => {
        const pending = venture.kind === 'loan' ? input.pendingByLoan[venture.id] : undefined;
        if (!pending) return venture;
        return {
            ...venture,
            capitalReturnedCents: Math.min(venture.principalCents, venture.capitalReturnedCents + Math.max(0, pending.capitalCents)),
            interestReturnedCents: venture.interestReturnedCents + Math.max(0, pending.interestCents),
        };
    });
    const suggestedTotal = suggestions.reduce((sum, s) => sum + s.amountCents, 0);
    for (const loan of paceLoans(input.monthIndex, input.pace)) {
        const amountCents = loan.monthIndex === input.monthIndex ? Math.max(0, loan.amountCents - suggestedTotal) : loan.amountCents;
        if (amountCents > 0) ventures.push(synthetic(`pace:${loan.monthIndex}`, amountCents, loan.termMonths));
    }
    suggestions.forEach((s, i) => ventures.push(synthetic(`suggestion:${i}`, s.amountCents, s.termMonths)));
    const books = computeCapitalBooks(input.contributions, ventures);
    const close = computeCapitalCloseout(books, input.members.map((m) => m.userId), input.rewardPercent);
    const out: Record<string, number> = {};
    for (const member of input.members) {
        const m = close.members[member.userId];
        out[member.userId] = m ? Math.max(0, m.feeInterest) + Math.max(0, m.agasajoInterest) : 0;
    }
    return out;
}

/** Atribución por bolsa (cuota/agasajo) proyectada, para calculateInterestDistribution. */
function projectBucketAttribution(input: SuggestionInput, suggestions: Array<{ amountCents: number; termMonths: number }>): InterestAttribution {
    const totals = projectAttribution(input, suggestions);
    // calculateInterestDistribution solo usa la suma cuota + agasajo para el umbral y el pago.
    return Object.fromEntries(Object.entries(totals).map(([userId, cents]) => [userId, { fee: cents, agasajo: 0 }]));
}

const centsOf = (dollars: number) => Math.max(0, toCents(dollars || 0));

/** Lo que recibiría cada socio en diciembre (dólares) con esta atribución y este interés propio. */
function payouts(participants: InterestParticipant[], policy: AnnualPolicy, attribution: InterestAttribution): Map<string, number> {
    const result = calculateInterestDistribution(participants, 0, true, policy, attribution);
    return new Map(result.distribution.map((row) => [row.userId, row.payout]));
}

export function exclusionFor(member: SuggestionMemberInput, monthIndex: number, ratePercent: number): ExclusionReason | null {
    if (['suspended', 'settled'].includes(member.status)) return 'suspended';
    if (monthIndex > LAST_LOAN_MONTH) return 'closed';
    if (ratePercent <= 0) return 'no_rate';
    if (member.overdue) return 'overdue';
    if (member.failedMonths > 0) return 'failed_months';
    if (member.hasActiveLoan) return 'active_loan';
    if (member.pendingRequest) return 'pending_request';
    if (member.maxTerm < 1) return 'no_term';
    return null;
}

/**
 * Calcula, para cada socio, cuánto le falta para el umbral y qué préstamo sugerirle. La meta
 * se mueve con los préstamos de todos, así que se recalcula SUGGESTION_ITERATIONS veces
 * sumando lo sugerido. Prioridad cuando la caja no alcanza: mayor pérdida estimada, luego
 * quien menos se ha prestado en el ciclo, luego el nombre.
 */
export function computeSuggestions(input: SuggestionInput): SuggestionResult {
    const threshold = Number(input.policy.thresholdPercent) || 0;
    const margin = input.marginPercent ?? SUGGESTION_MARGIN_PERCENT;
    const participants = input.members.map((m) => m.participant);
    let suggestions: Array<{ userId: string; option: LoanOption }> = [];
    let members: MemberSuggestion[] = [];

    for (let iteration = 0; iteration < SUGGESTION_ITERATIONS; iteration++) {
        // La sugerencia de cada uno cuenta en la meta de TODOS (también en la suya: financia
        // una parte de su propio préstamo con su dinero libre).
        const attribution = projectBucketAttribution(input, suggestions.map((s) => s.option));
        const without = payouts(participants, input.policy, attribution);

        members = input.members.map((member) => {
            const attributedCents = Math.round(attribution[member.userId]?.fee ?? 0);
            const ownPaidCents = centsOf(member.participant.interestGenerated);
            const ownPendingCents = centsOf(member.participant.interestPending);
            const own = ownPaidCents + ownPendingCents;
            const goalCents = ceilDiv(attributedCents * threshold, 100);
            const gapCents = Math.max(0, goalCents - own);
            const reaches = attributedCents > 0 ? gapCents === 0 : true;
            const excluded = reaches ? null : exclusionFor(member, input.monthIndex, input.ratePercent);
            const neededCents = Math.max(0, ceilDiv(attributedCents * threshold * (100 + margin), 10000) - own);
            const options = reaches || excluded ? [] : loanOptions(neededCents, gapCents, member.maxTerm, input.ratePercent, input.maxAmountCents);
            let payoutIfReach: number | null = null;
            const payoutIfNot = reaches ? null : without.get(member.userId) ?? null;
            if (options.length) {
                const withLoan = participants.map((p) => p.userId === member.userId
                    ? { ...p, interestPending: fromCents(toCents(p.interestPending || 0) + options[0].interestCents) }
                    : p);
                payoutIfReach = payouts(withLoan, input.policy, attribution).get(member.userId) ?? null;
            }
            return {
                userId: member.userId,
                fullName: member.fullName,
                firstName: member.firstName,
                status: member.status,
                attributedCents,
                ownPaidCents,
                ownPendingCents,
                goalCents,
                gapCents,
                reaches,
                excluded,
                options,
                suggested: false,
                noCash: false,
                rank: null,
                payoutIfReach,
                payoutIfNot,
            };
        });

        const lentBy = new Map(input.members.map((m) => [m.userId, m.lentThisCycleCents]));
        const loss = (m: MemberSuggestion) => toCents((m.payoutIfReach ?? 0) - (m.payoutIfNot ?? 0));
        const candidates = members
            .filter((m) => m.options.length)
            .sort((a, b) => loss(b) - loss(a)
                || (lentBy.get(a.userId) ?? 0) - (lentBy.get(b.userId) ?? 0)
                || a.fullName.localeCompare(b.fullName, 'es'));
        let remaining = Math.max(0, input.lendableNowCents);
        const next: Array<{ userId: string; option: LoanOption }> = [];
        candidates.forEach((member, i) => { member.rank = i + 1; });
        for (const member of candidates) {
            // La opción de plazo largo (la primera) es la de menor monto: si no cabe, no cabe ninguna.
            const option = member.options[0];
            if (option.amountCents <= remaining) {
                remaining -= option.amountCents;
                member.suggested = true;
                next.push({ userId: member.userId, option });
            } else {
                member.noCash = true;
            }
        }
        suggestions = next;
    }

    const suggestedTotalCents = suggestions.reduce((sum, s) => sum + s.option.amountCents, 0);
    return {
        thresholdPercent: threshold,
        marginPercent: margin,
        lendableNowCents: Math.max(0, input.lendableNowCents),
        suggestedTotalCents,
        members,
        suggestions,
        baseAttributionCents: projectAttribution(input, []),
    };
}

// ── Ritmo del grupo ──────────────────────────────────────────────────────────────────────

/**
 * Ritmo de préstamos: el promedio mensual de los últimos 3 meses completos del ciclo (o los que
 * haya) y el plazo promedio ponderado por monto. Sin meses completos → null (el llamador usa el
 * ciclo anterior).
 */
export function paceFromLoans(
    loans: Array<{ monthIndex: number; amountCents: number; termMonths: number }>,
    monthIndex: number,
    windowMonths = 3,
): { amountCents: number; termMonths: number } | null {
    const lastComplete = Math.min(monthIndex - 1, LAST_LOAN_MONTH);
    if (lastComplete < 0) return null;
    const first = Math.max(0, lastComplete - windowMonths + 1);
    const months = lastComplete - first + 1;
    const inWindow = loans.filter((l) => l.monthIndex >= first && l.monthIndex <= lastComplete);
    const total = inWindow.reduce((sum, l) => sum + l.amountCents, 0);
    return { amountCents: Math.round(total / months), termMonths: averageTerm(inWindow) };
}

/** Plazo promedio ponderado por monto, redondeado; 1 si no hay préstamos. */
export function averageTerm(loans: Array<{ amountCents: number; termMonths: number }>): number {
    const total = loans.reduce((sum, l) => sum + l.amountCents, 0);
    if (total <= 0) return 1;
    const weighted = loans.reduce((sum, l) => sum + l.amountCents * l.termMonths, 0);
    return Math.max(1, Math.round(weighted / total));
}

/**
 * Ritmo del ciclo anterior para enero: lo prestado de enero a noviembre ÷ 11, escalado por
 * cuántos socios tiene hoy el grupo frente a los que tenía.
 */
export function paceFromPreviousCycle(
    loans: Array<{ amountCents: number; termMonths: number }>,
    previousMembers: number,
    currentMembers: number,
): { amountCents: number; termMonths: number } | null {
    if (!loans.length || previousMembers <= 0) return null;
    const total = loans.reduce((sum, l) => sum + l.amountCents, 0);
    return {
        amountCents: Math.round(((total / (LAST_LOAN_MONTH + 1)) * currentMembers) / previousMembers),
        termMonths: averageTerm(loans),
    };
}

// ── Caja proyectada ──────────────────────────────────────────────────────────────────────

export interface CashProjectionInput {
    monthIndex: number;
    /** Caja de hoy (loadGroupCash().cash). */
    nowCashCents: number;
    /** Saldo al cerrar cada mes ya pasado (estado de cuenta de la caja); null si no hay. */
    pastClosingsCents: Array<number | null>;
    /** Lo que falta cobrar (base, sin multas ni gestión) de los cargos de cada mes del ciclo. */
    pendingByMonthCents: number[];
    /** Lo pendiente de meses ya vencidos o del mes actual (se espera cobrar el mes siguiente). */
    overdueCents: number;
    /** Fracción de lo vencido en el ciclo que se cobró (0–1). */
    collectionRate: number;
    /** Depósitos de ahorro extra por mes (promedio reciente). */
    extraPaceCents: number;
    /** Retiros de ahorro extra aprobados que faltan entregar. */
    withdrawalsCents: number;
    ratePercent: number;
    pace: Pace;
    suggestions: Array<{ amountCents: number; termMonths: number }>;
}

export interface CashMonth {
    monthIndex: number;
    kind: 'actual' | 'today' | 'projected';
    /** Real (meses pasados y hoy) o proyectado al ritmo de hoy. */
    baseCents: number | null;
    /** Proyectado si se toman las sugerencias (solo meses futuros). */
    withSuggestionsCents: number | null;
}

/**
 * Caja que el grupo tendrá cada mes hasta diciembre (antes de las entregas del cierre): la de
 * hoy, más lo que falta cobrar de cada mes por la tasa de cobro del ciclo, más el ahorro extra al
 * ritmo reciente, menos los préstamos al ritmo del grupo (y lo que vuelve de ellos), menos los
 * retiros aprobados. La línea «con sugerencias» presta además lo sugerido este mes.
 */
export function projectCash(input: CashProjectionInput): CashMonth[] {
    const months: CashMonth[] = [];
    const rate = Math.min(1, Math.max(0, input.collectionRate));
    const current = input.monthIndex;
    const flows = (withSuggestions: boolean): number[] => {
        const delta = new Array<number>(12).fill(0);
        if (current >= 11) return delta;
        const at = (m: number, cents: number) => { if (m > current && m <= 11) delta[m] += cents; };
        for (let m = current + 1; m <= 11; m++) {
            at(m, Math.round((input.pendingByMonthCents[m] ?? 0) * rate));
            if (m <= LAST_LOAN_MONTH) at(m, input.extraPaceCents);
        }
        at(current + 1, Math.round(input.overdueCents * rate) - input.withdrawalsCents);
        const lend = (m: number, amountCents: number, termMonths: number) => {
            // Lo prestado este mes sale de la caja en el punto del mes siguiente (hoy ya es real).
            at(Math.max(m, current + 1), -amountCents);
            const capital = Math.round(amountCents / termMonths);
            const interest = monthlyInterestCents(amountCents, input.ratePercent);
            for (let k = 1; k <= termMonths; k++) {
                const capitalPart = k === termMonths ? amountCents - capital * (termMonths - 1) : capital;
                at(m + k, Math.round((capitalPart + interest) * rate));
            }
        };
        const suggested = withSuggestions ? input.suggestions.reduce((sum, s) => sum + s.amountCents, 0) : 0;
        for (const loan of paceLoans(current, input.pace)) {
            const amount = loan.monthIndex === current ? Math.max(0, loan.amountCents - suggested) : loan.amountCents;
            if (amount > 0) lend(loan.monthIndex, amount, loan.termMonths);
        }
        if (withSuggestions) for (const s of input.suggestions) lend(current, s.amountCents, s.termMonths);
        return delta;
    };
    const base = flows(false);
    const withSug = flows(true);
    let runBase = input.nowCashCents;
    let runSug = input.nowCashCents;
    for (let m = 0; m <= 11; m++) {
        if (m < current) {
            months.push({ monthIndex: m, kind: 'actual', baseCents: input.pastClosingsCents[m] ?? null, withSuggestionsCents: null });
        } else if (m === current) {
            months.push({ monthIndex: m, kind: 'today', baseCents: input.nowCashCents, withSuggestionsCents: input.suggestions.length ? input.nowCashCents : null });
        } else {
            runBase += base[m];
            runSug += withSug[m];
            months.push({
                monthIndex: m,
                kind: 'projected',
                baseCents: runBase,
                withSuggestionsCents: input.suggestions.length ? runSug : null,
            });
        }
    }
    return months;
}

// ── Propuestas de una en una (docs/sugerencias-de-prestamo.md §6) ─────────────────────────

/**
 * A quién preguntarle ahora: el primero de la fila que todavía no fue preguntado en esta ronda
 * y cuyo préstamo (la opción de menor monto) cabe en lo que el grupo puede prestar hoy.
 */
export function nextOffer(result: SuggestionResult, alreadyAsked: Set<string>): MemberSuggestion | null {
    const queue = result.members
        .filter((m) => m.rank != null && m.options.length && !alreadyAsked.has(m.userId))
        .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    return queue.find((m) => m.options[0].amountCents <= result.lendableNowCents) ?? null;
}

export type OfferAnswer = { kind: 'option'; index: number } | { kind: 'decline' } | { kind: 'yes' };

const normalize = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[¡!¿?.,;:*"'()]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Respuesta a «Responde 1, 2 o NO». Solo mensajes cortos que empiezan con la respuesta: un texto
 * largo (un comprobante, una pregunta) no es una respuesta y sigue su camino normal (null).
 */
export function parseOfferAnswer(text: string, optionCount: number): OfferAnswer | null {
    const t = normalize(text || '');
    if (!t || t.length > 40) return null;
    const option = /^(?:(?:la|el|opcion|op)\s*)?(1|uno|2|dos)\b/.exec(t);
    if (option) {
        const index = ['1', 'uno'].includes(option[1]) ? 0 : 1;
        return index < optionCount ? { kind: 'option', index } : null;
    }
    if (/^(no|nop|nel|nada)\b/.test(t)) return { kind: 'decline' };
    if (/^(si|claro|ok|okay|dale|bueno|listo|me interesa|de acuerdo)\b/.test(t)) {
        return optionCount === 1 ? { kind: 'option', index: 0 } : { kind: 'yes' };
    }
    return null;
}

/** Plazo para responder: 24 horas desde que se pregunta. */
export const OFFER_TTL_HOURS = 24;

/**
 * Ronda de propuestas vigente (AAAA-MM): empieza el día siguiente al día de pago de cada mes, de
 * enero a noviembre, y dura hasta que empieza la siguiente. Antes del primer día de pago del
 * ciclo, o fuera de su año, no hay ronda (null). `today` es AAAA-MM-DD de Ecuador.
 */
export function roundPeriod(today: string, cycleYear: number, payDay: number): string | null {
    if (Number(today.slice(0, 4)) !== Number(cycleYear)) return null;
    for (let month0 = LAST_LOAN_MONTH; month0 >= 0; month0--) {
        if (summaryDate(cycleYear, month0, payDay) <= today) return `${cycleYear}-${String(month0 + 1).padStart(2, '0')}`;
    }
    return null;
}
