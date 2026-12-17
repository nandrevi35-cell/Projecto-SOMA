import { accountOf, accrualMonths, balanceHistory, categoryKey, expensesByCategory, flowBreakdown, monthFlows, ownFlow, recentWithoutInterest, statementDays, type FlowBreakdown } from '@/components/admin/personal/statement';
import { somaFineConcept, somaFundMonths, somaFundSeries, somaFundTotals } from '@/components/admin/personal/somaFund';
import { accountDays, accountFlows, accountItems, accountSomaFines, recentAccountItems, type AccountItem } from '@/components/admin/personal/account';
import type { Dashboard, GroupCashKind, Transaction } from '@/components/admin/personal/types';
import { fromCents, toCents } from '@/utils/money';

/**
 * `flow`: si el movimiento pasa el filtro Gastos o Ingresos (null = interés o préstamo a otros), y
 * `categoryKey` su categoría ("none" = sin categoría). Con eso la app filtra sin calcular nada.
 */
type FlowFields = { flow: 'income' | 'expense' | null; categoryKey: string; account: 'bank' | 'cash'; transfer: boolean };
const flowFields = (t: Transaction): FlowFields => ({ flow: ownFlow(t), categoryKey: categoryKey(t), account: accountOf(t), transfer: Boolean(t.transfer_id) });

export type MobileStatementRow = { id: string; kind: 'income' | 'expense'; amount: number; description: string; category: string | null; notes: string | null } & FlowFields;
export type MobileStatementDay = { day: string; closing: number | null; rows: MobileStatementRow[] };
export type MobilePersonalStatement = { days: MobileStatementDay[]; interest: { total: number; count: number } | null };

/**
 * Estado de cuenta del mes para «Mis finanzas» en la app, con las mismas funciones puras de la
 * web (statement.ts): días del más reciente al más antiguo con el saldo con que cerró cada uno
 * (calculado por el backend), y el interés diario del banco resumido en una sola cifra, como en
 * el Resumen de la web. El teléfono solo dibuja (docs/app-nativa.md).
 */
export function buildMobilePersonalStatement(transactions: Transaction[], account: 'bank' | 'cash' = 'bank'): MobilePersonalStatement {
  // Cada cuenta (banco o efectivo, docs/efectivo.md) tiene su estado de cuenta y su saldo.
  const days = statementDays(transactions.filter((t) => accountOf(t) === account))
    .map((day) => ({
      day: day.day,
      closing: day.closing,
      rows: day.rows
        .filter((t) => !t.interest_accrual_id)
        .map((t) => ({ id: t.id, kind: t.kind, amount: Number(t.amount), description: t.description, category: t.category_name ?? null, notes: t.notes ?? null, ...flowFields(t) })),
    }))
    .filter((day) => day.rows.length > 0);
  return { days, interest: account === 'bank' ? recentWithoutInterest(transactions, 0).interest : null };
}

export type MobileCashView = {
  bank: number;
  cash: number;
  /** Con lo que empezó el efectivo (para corregirlo). */
  opening: number;
  /** El estado de cuenta del efectivo en el mes: saldo al empezar y al cerrar, entró y salió. */
  monthStart: number | null;
  monthEnd: number | null;
  income: number;
  expense: number;
  statement: MobilePersonalStatement;
};

/** El efectivo (docs/efectivo.md), o null si no lo usa. Todo calculado aquí, como en la web. */
export function buildMobileCash(data: Dashboard): MobileCashView | null {
  if (!data.summary.cash_enabled) return null;
  const cashRows = (data.transactions ?? []).filter((t) => accountOf(t) === 'cash');
  const flows = monthFlows(cashRows);
  const toNumber = (value: string | number | null | undefined) => (value === null || value === undefined || value === '' ? null : Number(value));
  return {
    bank: Number(data.summary.bank_balance ?? data.summary.personal_balance) || 0,
    cash: Number(data.summary.cash_balance ?? 0) || 0,
    opening: Number((data.profile as { cash_opening_balance?: string | number } | undefined)?.cash_opening_balance ?? 0) || 0,
    monthStart: toNumber(data.cash_statement?.month_start),
    monthEnd: toNumber(data.cash_statement?.month_end),
    income: flows.income,
    expense: flows.expense,
    statement: buildMobilePersonalStatement(data.transactions ?? [], 'cash'),
  };
}

/** Un movimiento listo para dibujar: propio, o de la caja de un grupo con su multa al Fondo SOMA debajo. */
export type MobileMovementItem =
  | ({ type: 'personal'; id: string; kind: 'income' | 'expense'; amount: number; description: string; category: string | null; balanceAfter: number | null } & FlowFields)
  | {
      type: 'group';
      id: string;
      kind: GroupCashKind;
      title: string;
      detail: string | null;
      group: string;
      /** Con signo: positivo entró a la cuenta, negativo salió. */
      amount: number;
      /** Multa que pasó de la caja al Fondo SOMA sola (pagada con ahorro): no mueve el saldo. */
      transfer: boolean;
      balanceAfter: number;
      /** Las multas de este pago que pasaron al Fondo SOMA (no mueven el saldo). */
      fines: { id: string; amount: number; detail: string | null; balanceAfter: number }[];
    };

function personalItem(t: Transaction, balanceAfter: string | number | null | undefined): MobileMovementItem {
  const balance = balanceAfter === null || balanceAfter === undefined || balanceAfter === '' ? null : Number(balanceAfter);
  return { type: 'personal', id: t.id, kind: t.kind, amount: Number(t.amount), description: t.description, category: t.category_name ?? null, balanceAfter: balance, ...flowFields(t) };
}

function movementItem(item: AccountItem): MobileMovementItem {
  if (item.type === 'personal') return personalItem(item.transaction, item.transaction.balance_after);
  const row = item.row;
  return {
    type: 'group',
    id: row.id,
    kind: row.kind,
    title: row.title,
    detail: row.detail,
    group: row.groupName,
    amount: row.amount,
    transfer: row.transfer,
    balanceAfter: row.balanceAfter,
    fines: item.attached.map((fine) => ({ id: fine.id, amount: Math.abs(fine.amount), detail: fine.detail, balanceAfter: fine.balanceAfter })),
  };
}

const isInterestItem = (item: AccountItem) => item.type === 'personal' && Boolean(item.transaction.interest_accrual_id);

/** Como el Resumen de la web: los últimos 6 sin el interés diario, que va en una sola línea. */
function recentMovements(data: Dashboard): MobilePersonalOverview['recent'] {
  const transactions = data.transactions ?? [];
  if (data.account_statement) {
    const recent = recentAccountItems(accountItems(data.account_statement.rows, transactions));
    return { wholeAccount: true, items: recent.items.map(movementItem), interest: recent.interest };
  }
  const recent = recentWithoutInterest(transactions);
  return { wholeAccount: false, items: recent.rows.map((t) => personalItem(t, t.balance_after)), interest: recent.interest };
}

export type MobileAccountStatement = {
  monthStart: number;
  monthEnd: number;
  /** Lo que entró y salió de la cuenta en el mes (los traspasos al Fondo SOMA no cuentan). */
  income: number;
  expense: number;
  groupsIncome: number;
  groupsExpense: number;
  /** Multas que pasaron de la caja de los grupos al Fondo SOMA en el mes. */
  somaFines: number;
  /** Del día más reciente al más antiguo, con el saldo de la cuenta con que cerró cada uno. */
  days: { day: string; closing: number; items: MobileMovementItem[] }[];
  interest: { total: number; count: number } | null;
};

/**
 * «Movimientos» con grupos vinculados: el estado de cuenta de TODA la cuenta del banco
 * (MovementsPanel.tsx → AccountMovementsPanel en la web, con las funciones de `account.ts`). El
 * interés diario va en una sola cifra, como en el estado de cuenta propio de la app. `null` sin
 * grupos vinculados: entonces `statement_view` ya es el de la cuenta.
 */
export function buildMobileAccountStatement(data: Dashboard): MobileAccountStatement | null {
  const statement = data.account_statement;
  if (!statement) return null;
  const items = accountItems(statement.rows, data.transactions ?? []);
  const flows = accountFlows(statement.rows);
  const days = accountDays(items)
    .map((day) => ({ day: day.day, closing: day.closing, items: day.items.filter((item) => !isInterestItem(item)).map(movementItem) }))
    .filter((day) => day.items.length > 0);
  return {
    monthStart: statement.month_start,
    monthEnd: statement.month_end,
    income: flows.income,
    expense: flows.expense,
    groupsIncome: flows.groupsIncome,
    groupsExpense: flows.groupsExpense,
    somaFines: accountSomaFines(statement.rows),
    days,
    interest: recentAccountItems(items, 0).interest,
  };
}

function historyBars(points: { date: string; balance: number }[]) {
  const values = points.map((p) => p.balance);
  const low = Math.min(...values, 0);
  const high = Math.max(...values, 0);
  const range = high - low || 1;
  return points.map((p) => ({ ...p, height: 0.08 + (0.92 * (p.balance - low)) / range }));
}

const sum = (values: number[]) => fromCents(values.reduce((total, value) => total + toCents(value), 0));

export type MobilePersonalOverview = {
  /** «Total bajo gestión» (con grupos) o «Tu saldo» (sin grupos). */
  hero: {
    total: number;
    withGroups: boolean;
    parts: { key: 'own' | 'groups' | 'soma'; label: string; value: number; share: number }[];
    /** Con efectivo: cuánto del dinero propio está en el banco y cuánto en efectivo. */
    split: { bank: number; cash: number } | null;
    /** Saldo personal de los últimos meses (cierre de cada día con movimientos, a lo más 40);
     *  `height` 0–1 entre el mínimo y el máximo, para dibujar columnas sin hacer cuentas. */
    history: { date: string; balance: number; height: number }[];
    /** Qué saldo dibujan las columnas: el de toda la cuenta (con grupos vinculados) o el propio. */
    historyLabel: string;
    change: number;
    since: string | null;
  };
  /** «Últimos movimientos» del Resumen: con grupos vinculados, los de toda la cuenta. */
  recent: { wholeAccount: boolean; items: MobileMovementItem[]; interest: { total: number; count: number } | null };
  groups: { id: string; name: string; capital: number; somaFund: number }[];
  month: {
    income: number;
    expense: number;
    interest: number;
    net: number;
    /** Ancho de cada barra (0–1) en la misma escala. */
    incomeShare: number;
    expenseShare: number;
    categories: { key: string; name: string; amount: number; share: number; width: number }[];
  };
  payables: { total: number; count: number };
  receivables: { total: number; count: number };
  attention: { id: string; kind: 'payment' | 'loan'; title: string; detail: string; amount: number }[];
  interest:
    | null
    | {
        enabled: boolean;
        rateLabel: string;
        next: { amount: number; on: string; days: number; base: number } | null;
        monthTotal: number;
        yearTotal: number;
        lifetimeTotal: number;
        /** Últimos 14 días acreditados, del más antiguo al más reciente; `height` 0–1. */
        bars: { on: string; amount: number; height: number }[];
        months: { month: string; total: number; days: { on: string; days: number; amount: number; base: number; estimated: boolean }[] }[];
      };
};

/**
 * El Resumen de «Mis finanzas» para la app, con las mismas cuentas que `Overview.tsx` de la web:
 * total bajo gestión en tres partes (dinero propio, caja de los grupos que administra y Fondos de
 * SOMA), el mes (entró, salió, en qué), lo que pide atención y el interés diario.
 */
export function buildMobilePersonalOverview(data: Dashboard, today: string): MobilePersonalOverview {
  const personal = Number(data.summary.personal_balance) || 0;
  const capital = Number(data.summary.linked_capital) || 0;
  const somaFund = Number(data.summary.soma_fund ?? 0) || 0;
  const withGroups = (data.linked_groups ?? []).length > 0;
  const rawParts = [
    { key: 'own' as const, label: 'Dinero propio', value: personal },
    { key: 'groups' as const, label: 'Grupos que administras', value: capital },
    { key: 'soma' as const, label: 'Fondos de SOMA', value: somaFund },
  ];
  const positive = rawParts.reduce((total, part) => total + Math.max(part.value, 0), 0);
  // Con grupos vinculados la gráfica es la de TODA la cuenta (Overview.tsx de la web), no solo lo propio.
  const accountHistory = data.account_statement?.history ?? [];
  const wholeAccount = accountHistory.length > 0;
  const history = wholeAccount ? accountHistory : balanceHistory(data.balance_history);
  // Efectivo (docs/efectivo.md): la gráfica es de la cuenta del banco, su punto final no lo lleva.
  const cashEnabled = Boolean(data.summary.cash_enabled);
  const bank = Number(data.summary.bank_balance ?? personal) || 0;
  const cash = cashEnabled ? Number(data.summary.cash_balance ?? 0) || 0 : 0;
  const current = wholeAccount ? fromCents(toCents(Number(data.summary.balance) || 0) - toCents(cash)) : cashEnabled ? bank : personal;

  const transactions = data.transactions ?? [];
  const interestMonth = data.interest?.summary.monthTotal ?? 0;
  const income = fromCents(toCents(data.summary.income) - toCents(data.summary.loan_recovered));
  const expense = Number(data.summary.expense) || 0;
  const scale = Math.max(income, expense, 0.01);
  const { slices } = expensesByCategory(transactions);
  const top = slices[0]?.amount ?? 0;

  const plannedExpenses = (data.plans ?? []).filter((p) => p.status === 'planned' && p.kind === 'expense');
  const obligationExpenses = (data.obligations ?? []).filter((o) => o.kind === 'expense');
  const loans = data.loans ?? [];

  const attention: MobilePersonalOverview['attention'] = [
    ...obligationExpenses
      .filter((o) => o.due_on.slice(0, 10) <= today)
      .map((o) => ({ id: o.id, kind: 'payment' as const, title: o.description, detail: o.due_on.slice(0, 10), amount: Number(o.amount) })),
    ...loans
      .filter((l) => l.reminder_due)
      .map((l) => ({ id: l.id, kind: 'loan' as const, title: l.borrower_name, detail: 'Recordar el cobro', amount: Number(l.outstanding_amount) })),
  ];

  const interest = data.interest;
  let interestView: MobilePersonalOverview['interest'] = null;
  if (interest) {
    const recent = [...interest.accruals].reverse().slice(-14);
    const highest = Math.max(...recent.map((a) => a.recordedAmount || a.computedAmount), 0.01);
    interestView = {
      enabled: interest.settings.enabled,
      rateLabel: interest.rateLabel,
      next: interest.summary.next
        ? { amount: interest.summary.next.estimatedAmount, on: interest.summary.next.accrualOn, days: interest.summary.next.days, base: interest.summary.next.baseBalance }
        : null,
      monthTotal: interest.summary.monthTotal,
      yearTotal: interest.summary.yearTotal,
      lifetimeTotal: interest.summary.lifetimeTotal,
      bars: recent.map((a) => {
        const amount = a.recordedAmount || a.computedAmount;
        return { on: a.accrualOn, amount, height: amount / highest };
      }),
      months: accrualMonths(interest.accruals).map((group) => ({
        month: group.month,
        total: group.total,
        days: group.items.map((a) => ({ on: a.accrualOn, days: a.days, amount: a.recordedAmount || a.computedAmount, base: a.baseBalance, estimated: a.estimated })),
      })),
    };
  }

  return {
    hero: {
      total: Number(data.summary.balance) || 0,
      withGroups,
      parts: rawParts.map((part) => ({
        ...part,
        share: positive > 0 ? Math.max(part.value, 0) / positive : part.key === 'own' ? 1 : 0,
      })),
      split: cashEnabled ? { bank, cash } : null,
      history: historyBars(history.slice(-40)),
      historyLabel: wholeAccount ? 'Saldo de la cuenta' : cashEnabled ? 'Tu cuenta del banco' : withGroups ? 'Tu dinero personal' : 'Tu saldo',
      change: history[0] ? fromCents(toCents(current) - toCents(history[0].balance)) : 0,
      since: history[0]?.date ?? null,
    },
    recent: recentMovements(data),
    groups: (data.linked_groups ?? []).map((g) => ({ id: g.id, name: g.name, capital: Number(g.capital_available) || 0, somaFund: Number(g.soma_fund ?? 0) || 0 })),
    month: {
      income,
      expense,
      interest: interestMonth,
      net: fromCents(toCents(income) - toCents(expense)),
      incomeShare: income > 0 ? income / scale : 0,
      expenseShare: expense > 0 ? expense / scale : 0,
      categories: slices.map((s) => ({ key: s.key, name: s.name, amount: s.amount, share: s.share, width: top > 0 ? s.amount / top : 0 })),
    },
    payables: {
      total: sum([...obligationExpenses.map((o) => Number(o.amount)), ...plannedExpenses.map((p) => Number(p.amount))]),
      count: obligationExpenses.length + plannedExpenses.length,
    },
    receivables: { total: sum(loans.map((l) => Number(l.outstanding_amount))), count: loans.length },
    attention,
    interest: interestView,
  };
}

export type MobileSomaFund = {
  total: number;
  count: number;
  withSavings: number;
  series: { date: string; balance: number }[];
  byGroup: { label: string; amount: number }[];
  byConcept: { label: string; amount: number; width: number }[];
  months: { month: string; total: number; rows: { id: string; day: string; amount: number; concept: string; member: string | null; group: string; viaSavings: boolean; balanceAfter: number }[] }[];
};

/** «Fondos de SOMA» (docs/multas-al-fondo-soma.md) con las funciones de la web (somaFund.ts). */
export function buildMobileSomaFund(data: Dashboard): MobileSomaFund {
  const movements = data.soma_fund_movements ?? [];
  const totals = somaFundTotals(movements);
  const top = totals.byConcept[0]?.amount ?? 0;
  return {
    total: totals.total,
    count: totals.count,
    withSavings: totals.withSavings,
    series: somaFundSeries(movements),
    byGroup: totals.byGroup,
    byConcept: totals.byConcept.map((c) => ({ ...c, width: top > 0 ? c.amount / top : 0 })),
    months: somaFundMonths(movements).map((month) => ({
      month: month.month,
      total: month.total,
      rows: month.rows.map((m) => ({
        id: m.id,
        day: m.day,
        amount: m.amount,
        concept: somaFineConcept(m),
        member: m.memberName,
        group: m.groupName,
        viaSavings: m.via === 'savings',
        balanceAfter: m.balanceAfter,
      })),
    })),
  };
}

// ------------------------------------------------------------------ gastos e ingresos
export type MobileFlows = {
  income: FlowBreakdown;
  expense: FlowBreakdown;
  /** Los gastos e ingresos propios del mes de las dos cuentas (banco y efectivo), por día. */
  days: { day: string; rows: MobileStatementRow[] }[];
};

/**
 * Los filtros Gastos e Ingresos de «Movimientos» (y los toques en «¿Cómo va tu mes?»): el total del
 * mes, cuántos movimientos y cada categoría con su total, con `flowBreakdown`, la misma función de
 * la web. El teléfono solo elige cuál mostrar (docs/app-nativa.md).
 */
export function buildMobileFlows(transactions: Transaction[]): MobileFlows {
  const days = statementDays(transactions.filter((t) => ownFlow(t) !== null)).map((day) => ({
    day: day.day,
    rows: day.rows.map((t) => ({ id: t.id, kind: t.kind, amount: Number(t.amount), description: t.description, category: t.category_name ?? null, notes: t.notes ?? null, ...flowFields(t) })),
  }));
  return { income: flowBreakdown(transactions, 'income'), expense: flowBreakdown(transactions, 'expense'), days };
}
