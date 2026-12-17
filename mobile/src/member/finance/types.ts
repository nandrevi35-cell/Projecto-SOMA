// Lo que la app usa del tablero de gestión personal (GET /personal-management/me, el mismo
// que la web del socio). Todo el dinero llega calculado del servidor: la app solo lo dibuja.
export type Kind = "income" | "expense";

export type Category = { id: string; kind: Kind; name: string };

export type Transaction = {
  id: string;
  kind: Kind;
  amount: string;
  occurred_on: string;
  description: string;
  notes?: string | null;
  category_name?: string | null;
  interest_accrual_id?: string | null;
  balance_after?: string | null;
};

/** Pago por realizar: solo llega su vencimiento actual. */
export type Obligation = {
  id: string;
  kind: Kind;
  frequency: string;
  amount: string;
  description: string;
  due_on: string;
  reminder_due: boolean;
  category_name?: string | null;
};

/** Gasto o ingreso previsto: no mueve el saldo hasta que se marca como cumplido. */
export type Plan = {
  id: string;
  kind: Kind;
  amount: string;
  planned_on: string;
  description: string;
  notes?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  status: "planned" | "completed" | "cancelled";
};

export type PersonalLoan = {
  id: string;
  borrower_name: string;
  description?: string | null;
  original_amount: string;
  outstanding_amount: string;
  lent_on: string;
  reminder_on?: string | null;
  reminder_due: boolean;
  payments: { id: string; amount: string; paid_on: string; notes?: string | null }[];
};

export type Goal = {
  id: string;
  name: string;
  target_amount: string;
  target_on: string | null;
  /** Calculado en el backend (personal-goals.ts). */
  plan: { saved: number; remaining: number; progress: number; achieved: boolean; monthsLeft: number | null; perMonth: number | null; late: boolean };
};

export type GoalsBlock = { goals: Goal[]; totalSaved: number; free: number; shortfall: number };

/** Tipo de entrada de la caja de un grupo (frontend `lib/cashStatement.ts`). */
export type GroupCashKind = "payment" | "loan" | "movement_in" | "movement_out" | "movement_recovery" | "closeout_payout" | "closeout_reversal" | "admin_fee_payout" | "admin_fee_reversal" | "soma_fines";

/**
 * Qué filtro pasa un movimiento propio (Gastos o Ingresos; null = interés o préstamo a otros) y su
 * categoría ("none" = sin categoría). Lo decide el gateway; la app solo compara.
 */
export type FlowFields = {
  flow?: Kind | null;
  categoryKey?: string;
  /** Efectivo (docs/efectivo.md): de qué cuenta es y si es un retiro/depósito (no es gasto ni ingreso). */
  account?: "bank" | "cash";
  transfer?: boolean;
};

export type StatementRow = { id: string; kind: Kind; amount: number; description: string; category: string | null; notes: string | null } & FlowFields;

/** Un movimiento listo para dibujar (mobilePersonalView.ts `MobileMovementItem`). */
export type MovementItem =
  | ({ type: "personal"; id: string; kind: Kind; amount: number; description: string; category: string | null; balanceAfter: number | null } & FlowFields)
  | {
      type: "group";
      id: string;
      kind: GroupCashKind;
      title: string;
      detail: string | null;
      group: string;
      amount: number;
      transfer: boolean;
      balanceAfter: number;
      fines: { id: string; amount: number; detail: string | null; balanceAfter: number }[];
    };

/** «Movimientos» con grupos vinculados: toda la cuenta del banco (`buildMobileAccountStatement`). */
export type AccountView = {
  monthStart: number;
  monthEnd: number;
  income: number;
  expense: number;
  groupsIncome: number;
  groupsExpense: number;
  somaFines: number;
  days: { day: string; closing: number; items: MovementItem[] }[];
  interest: { total: number; count: number } | null;
};

/** Armado en el gateway con las funciones de la web (mobilePersonalView.ts). */
export type StatementView = {
  days: { day: string; closing: number | null; rows: StatementRow[] }[];
  interest: { total: number; count: number } | null;
};

/** El efectivo (`buildMobileCash`): saldos y su propio estado de cuenta del mes. */
export type CashView = {
  bank: number;
  cash: number;
  opening: number;
  monthStart: number | null;
  monthEnd: number | null;
  income: number;
  expense: number;
  statement: StatementView;
};

export type MyFinance = {
  month: string;
  profile: { first_name: string };
  summary: { income: string; expense: string; personal_balance: number; balance: number; linked_capital: number; soma_fund?: number };
  transactions: Transaction[];
  categories: Category[];
  descriptions: string[];
  obligations: Obligation[];
  loans: PersonalLoan[];
  linked_groups: { id: string; name: string; capital_available: number; soma_fund?: number }[];
  plans: Plan[] | null;
  goals?: GoalsBlock | null;
  statement_view?: StatementView;
  overview_view?: OverviewView;
  soma_fund_view?: SomaFundView;
  /** `null` sin grupos vinculados. */
  account_view?: AccountView | null;
  /** Totales de los filtros Gastos e Ingresos (`buildMobileFlows`). */
  flows_view?: { income: FlowBreakdown; expense: FlowBreakdown; days?: { day: string; rows: StatementRow[] }[] };
  /** `null` si no usa efectivo (docs/efectivo.md). */
  cash_view?: CashView | null;
};

/** El detalle de gastos o ingresos del mes (statement.ts `flowBreakdown` en la web). */
export type FlowBreakdown = {
  kind: Kind;
  total: number;
  count: number;
  categories: { key: string; name: string; color: string; amount: number; share: number; count: number }[];
  /** Interés o préstamos del mismo tipo, que no cuentan en el total. */
  others: number;
};

/** Resumen (mobilePersonalView.ts `buildMobilePersonalOverview`): todo llega calculado. */
export type OverviewView = {
  hero: {
    total: number;
    withGroups: boolean;
    parts: { key: "own" | "groups" | "soma"; label: string; value: number; share: number }[];
    /** Con efectivo: cuánto del dinero propio está en el banco y cuánto en efectivo. */
    split?: { bank: number; cash: number } | null;
    history: { date: string; balance: number; height: number }[];
    historyLabel?: string;
    change: number;
    since: string | null;
  };
  recent?: { wholeAccount: boolean; items: MovementItem[]; interest: { total: number; count: number } | null };
  groups: { id: string; name: string; capital: number; somaFund: number }[];
  month: {
    income: number;
    expense: number;
    interest: number;
    net: number;
    incomeShare: number;
    expenseShare: number;
    categories: { key: string; name: string; amount: number; share: number; width: number }[];
  };
  payables: { total: number; count: number };
  receivables: { total: number; count: number };
  attention: { id: string; kind: "payment" | "loan"; title: string; detail: string; amount: number }[];
  interest: null | {
    enabled: boolean;
    rateLabel: string;
    next: { amount: number; on: string; days: number; base: number } | null;
    monthTotal: number;
    yearTotal: number;
    lifetimeTotal: number;
    bars: { on: string; amount: number; height: number }[];
    months: { month: string; total: number; days: { on: string; days: number; amount: number; base: number; estimated: boolean }[] }[];
  };
};

/** Fondos de SOMA (mobilePersonalView.ts `buildMobileSomaFund`). */
export type SomaFundView = {
  total: number;
  count: number;
  withSavings: number;
  series: { date: string; balance: number }[];
  byGroup: { label: string; amount: number }[];
  byConcept: { label: string; amount: number; width: number }[];
  months: { month: string; total: number; rows: { id: string; day: string; amount: number; concept: string; member: string | null; group: string; viaSavings: boolean; balanceAfter: number }[] }[];
};
