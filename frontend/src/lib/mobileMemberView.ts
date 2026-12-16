// Vista del socio para la app nativa de Android (docs/app-nativa.md).
//
// La app dibuja pantallas nativas, pero NO calcula dinero: todo lo que muestra sale de aquí,
// del servidor, con las mismas funciones puras que usa el panel web (memberFinance,
// memberPanel, memberCloseout). Así una APK instalada nunca se queda con una fórmula vieja de
// multas o de ahorro, y la web y la app no pueden contradecirse.
import { roundMoney } from '@/utils/money';
import { buildLoanViews, computeKpis, CONCEPTS, enrichAll, type EnrichedCharge, type LoanView, type RawCharge } from './memberFinance';
import {
    buildDueSummary, buildGroupRules, dueComposition, type CompositionPart, buildPaidHistory, buildYearMonths, ecuadorDay, fineGrowthPerDay,
    savingsGoal, summarizeLoan, type GroupRule, type MonthState, type PaidGroup,
} from './memberPanel';
import { closeoutLines, deliveredShare, type CloseoutLine, type MemberCloseout } from './memberCloseout';

export interface MobileGroupInfo { id: string; name: string; slug: string; cycleYear: number; memberCount: number }

export interface MobileChargeLine {
    id: string;
    concept: string;
    label: string;
    color: string;
    period: string;
    dueDay: string;
    amount: number;       // lo que hay que pagar hoy (base pendiente + multa viva)
    pendingBase: number;
    fine: number;
    daysOverdue: number;
    partial: boolean;
    status: string;
}

export interface MobileDueGroup {
    key: string;
    overdue: boolean;
    dueDay: string | null;
    total: number;
    /** Por concepto y las multas al final; suma exactamente `total` (la barra de «Tienes atrasado»). */
    composition: CompositionPart[];
    lines: MobileChargeLine[];
}

export interface MobileMonth {
    index: number;
    period: string;
    state: MonthState;
    total: number;
    paid: number;
    pending: number;
    lines: Array<{ id: string; label: string; color: string; amount: number; paid: number; pending: number; status: string }>;
}

export interface MobileLoan {
    id: string;
    original: number;
    rate: number;
    term: number;
    status: string;
    capitalTotal: number;
    capitalPaid: number;
    interestTotal: number;
    interestPaid: number;
    remaining: number;
    progress: number;
    capitalLeft: number;
    interestLeft: number;
    installmentsLeft: number;
    overdueInstallments: number;
    installments: Array<{ period: string; label: string; dueDay: string; capital: number; interest: number; total: number; pending: number; status: string }>;
}

export interface MobileCloseout {
    year: number;
    entitlement: number;
    paid: number;
    remaining: number;
    deliveredPct: number;
    lines: CloseoutLine[];
    interestLines: string[];
    payouts: Array<{ amount: number; paidAt: string; method: string }>;
}

export interface MobileMemberGroupView {
    group: MobileGroupInfo;
    asOf: string;
    today: string;
    savings: { saved: number; target: number; pct: number; fee: number; agasajo: number };
    due: {
        total: number;
        overdueTotal: number;
        overdueFines: number;
        overdueCount: number;
        overdueSince: string | null;
        finePerDay: number;
        next: { dueDay: string; total: number; count: number } | null;
        groups: MobileDueGroup[];
    };
    paid: PaidGroup[];
    year: number;
    months: MobileMonth[];
    loans: MobileLoan[];
    rules: GroupRule[];
    roster: Array<{ id: string; name: string; status: string }>;
    closeout: MobileCloseout | null;
}

function chargeLine(c: EnrichedCharge): MobileChargeLine {
    const meta = CONCEPTS[c.conceptKey];
    return {
        id: c.id, concept: c.conceptKey, label: meta.label, color: meta.color, period: c.period,
        dueDay: ecuadorDay(c.due_date), amount: c.totalPending, pendingBase: c.pendingBase, fine: c.fine,
        daysOverdue: c.daysOverdue, partial: c.paidNum > 0 && c.liveStatus !== 'paid', status: c.liveStatus,
    };
}

function loanView(loan: LoanView): MobileLoan {
    const summary = summarizeLoan(loan);
    return {
        id: loan.id, original: loan.original, rate: loan.rate, term: loan.term, status: loan.status,
        capitalTotal: loan.capitalTotal, capitalPaid: loan.capitalPaid, interestTotal: loan.interestTotal,
        interestPaid: loan.interestPaid, remaining: loan.remaining, progress: loan.progress,
        capitalLeft: summary.capitalLeft, interestLeft: summary.interestLeft,
        installmentsLeft: summary.installmentsLeft, overdueInstallments: summary.overdueInstallments,
        installments: loan.installments.map((i) => ({
            period: i.period, label: i.label, dueDay: ecuadorDay(i.due_date), capital: i.capitalAmt,
            interest: i.interestAmt, total: i.totalAmt, pending: i.totalPending, status: i.status,
        })),
    };
}

/** Solo un cierre aprobado llega al socio (mientras es borrador, los montos cambian). */
function closeoutView(closeout: MemberCloseout | null | undefined): MobileCloseout | null {
    const member = closeout?.member;
    if (!closeout || closeout.status !== 'frozen' || !member) return null;
    return {
        year: closeout.year,
        entitlement: member.entitlement,
        paid: member.paid,
        remaining: member.remaining,
        deliveredPct: deliveredShare(member),
        lines: closeoutLines(member),
        interestLines: closeout.interestLines ?? [],
        payouts: (closeout.payouts ?? []).map((p) => ({ amount: p.amount, paidAt: p.paidAt, method: p.method })),
    };
}

export function buildMemberGroupView(input: {
    group: MobileGroupInfo;
    config: Record<string, unknown>;
    failedMonthsLimit?: number;
    raw: RawCharge[];
    loans: unknown[];
    now: Date;
    roster: Array<{ id: string; name: string; status: string }>;
    closeout?: MemberCloseout | null;
}): MobileMemberGroupView {
    const { config, raw, now } = input;
    const loans = input.loans as never[];
    const charges = enrichAll(raw, config, now, loans);
    const kpis = computeKpis(charges, now);
    const due = buildDueSummary(charges);
    const goal = savingsGoal(charges);
    const year = input.group.cycleYear || Number(ecuadorDay(now).slice(0, 4));
    return {
        group: input.group,
        asOf: now.toISOString(),
        today: ecuadorDay(now),
        savings: { saved: goal.saved, target: goal.target, pct: goal.pct, fee: roundMoney(kpis.ahorroCuotas), agasajo: roundMoney(kpis.ahorroAgasajo) },
        due: {
            total: due.total,
            overdueTotal: due.overdueTotal,
            overdueFines: due.overdueFines,
            overdueCount: due.overdueCount,
            overdueSince: due.overdueSince,
            finePerDay: fineGrowthPerDay(charges, (moment) => enrichAll(raw, config, moment, loans), now),
            next: due.next,
            groups: due.groups.map((g) => ({ key: g.key, overdue: g.overdue, dueDay: g.dueDay, total: g.total, composition: dueComposition(g.lines), lines: g.lines.map((l) => chargeLine(l.charge)) })),
        },
        paid: buildPaidHistory(charges),
        year,
        months: buildYearMonths(charges, year).map((m) => ({
            index: m.index, period: m.period, state: m.state, total: m.total, paid: m.paid, pending: m.pending,
            lines: m.charges.map((c) => {
                const meta = CONCEPTS[c.conceptKey];
                return { id: c.id, label: meta.label, color: meta.color, amount: c.amountNum, paid: c.paidNum, pending: c.liveStatus === 'paid' ? 0 : c.totalPending, status: c.liveStatus };
            }),
        })),
        loans: buildLoanViews(loans, charges).map(loanView),
        rules: buildGroupRules(config, input.failedMonthsLimit ?? 0),
        roster: input.roster,
        closeout: closeoutView(input.closeout),
    };
}
