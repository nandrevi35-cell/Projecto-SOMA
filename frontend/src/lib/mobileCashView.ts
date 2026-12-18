// Caja de un grupo para la app nativa de Android (docs/app-nativa.md → «Caja nativa»).
//
// El administrador (o el socio que administra el grupo, docs/admin-de-grupo.md) ve aquí a cada
// socio con lo que debe HOY. Se calcula con las mismas funciones puras del panel del socio
// (memberFinance + memberPanel), así que el número de cada fila es exactamente el que ese socio
// ve en su propia app: la app solo dibuja, nunca suma dinero.
import { roundMoney } from '@/utils/money';
import { enrichAll, type RawCharge } from './memberFinance';
import { buildDueSummary, ecuadorDay } from './memberPanel';
import { formatMemberName, type MemberNameParts } from './memberName';

export type CashMemberState = 'overdue' | 'due' | 'clear';

export interface CashMemberRow {
    id: string;
    name: string;
    /** active / suspended / settled (group_members.status). */
    status: string;
    isSoma: boolean;
    isExtra: boolean;
    state: CashMemberState;
    overdueTotal: number;
    overdueFines: number;
    overdueCount: number;
    overdueSince: string | null;
    next: { dueDay: string; total: number } | null;
    /** Todo lo que tiene abierto (atrasado + lo que vence después), con multas. */
    total: number;
    /** Lo que queda de sus préstamos (capital + interés aún no pagados). */
    loanLeft: number;
}

export interface CashView {
    group: { id: string; name: string; slug: string; cycleYear: number };
    asOf: string;
    today: string;
    totals: {
        overdueTotal: number;
        overdueFines: number;
        overdueMembers: number;
        openTotal: number;
        clearMembers: number;
        members: number;
    };
    members: CashMemberRow[];
}

export type CashMember = MemberNameParts & { id: string; status?: string | null; is_soma?: boolean; is_extra_account?: boolean };

const LOAN_TYPES = new Set(['loan_capital', 'loan_interest', 'loan_payment']);
const STATE_RANK: Record<CashMemberState, number> = { overdue: 0, due: 1, clear: 2 };

export function buildCashView(input: {
    group: { id: string; name: string; slug: string; cycleYear: number };
    config: Record<string, unknown>;
    members: CashMember[];
    charges: RawCharge[];
    loans: Array<{ user_id?: string }>;
    now: Date;
}): CashView {
    const chargesBy = new Map<string, RawCharge[]>();
    for (const charge of input.charges) {
        const userId = String((charge as { user_id?: unknown }).user_id ?? '');
        if (!chargesBy.has(userId)) chargesBy.set(userId, []);
        chargesBy.get(userId)!.push(charge);
    }
    const loansBy = new Map<string, unknown[]>();
    for (const loan of input.loans) {
        const userId = String(loan.user_id ?? '');
        if (!loansBy.has(userId)) loansBy.set(userId, []);
        loansBy.get(userId)!.push(loan);
    }

    const rows: CashMemberRow[] = input.members.map((member) => {
        const charges = enrichAll(chargesBy.get(member.id) ?? [], input.config, input.now, (loansBy.get(member.id) ?? []) as never[]);
        const due = buildDueSummary(charges);
        const loanLeft = roundMoney(
            charges.filter((c) => LOAN_TYPES.has(String(c.type)) && c.liveStatus !== 'paid').reduce((sum, c) => sum + c.pendingBase, 0),
        );
        const state: CashMemberState = due.overdueTotal > 0 ? 'overdue' : due.total > 0 ? 'due' : 'clear';
        return {
            id: member.id,
            name: formatMemberName(member),
            status: member.status || 'active',
            isSoma: member.is_soma === true,
            isExtra: member.is_extra_account === true,
            state,
            overdueTotal: due.overdueTotal,
            overdueFines: due.overdueFines,
            overdueCount: due.overdueCount,
            overdueSince: due.overdueSince,
            next: due.next ? { dueDay: due.next.dueDay, total: due.next.total } : null,
            total: due.total,
            loanLeft,
        };
    });

    rows.sort((a, b) =>
        STATE_RANK[a.state] - STATE_RANK[b.state]
        || (a.state === 'overdue' ? b.overdueTotal - a.overdueTotal : 0)
        || (a.state === 'due' ? (a.next?.dueDay ?? '').localeCompare(b.next?.dueDay ?? '') : 0)
        || a.name.localeCompare(b.name, 'es'),
    );

    const sum = (values: number[]) => roundMoney(values.reduce((s, v) => s + v, 0));
    return {
        group: input.group,
        asOf: input.now.toISOString(),
        today: ecuadorDay(input.now),
        totals: {
            overdueTotal: sum(rows.map((r) => r.overdueTotal)),
            overdueFines: sum(rows.map((r) => r.overdueFines)),
            overdueMembers: rows.filter((r) => r.state === 'overdue').length,
            openTotal: sum(rows.map((r) => r.total)),
            clearMembers: rows.filter((r) => r.state === 'clear').length,
            members: rows.length,
        },
        members: rows,
    };
}
