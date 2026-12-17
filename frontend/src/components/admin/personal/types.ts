// Tipos de la respuesta de `GET /api/admin/personal/:userId`. Los campos que vienen directo de
// SQL conservan su nombre en snake_case; el bloque `interest` lo arma el servicio en camelCase.

export type MovementKind = "income" | "expense";

export interface Category {
  id: string;
  kind: MovementKind;
  name: string;
  color: string;
}

export interface Transaction {
  id: string;
  kind: MovementKind;
  amount: string;
  occurred_on: string;
  description: string;
  notes?: string;
  category_id?: string;
  category_name?: string;
  category_color?: string;
  loan_id?: string;
  repayment_loan_id?: string;
  obligation_id?: string;
  /** Presente solo en los movimientos que generó el interés diario. */
  interest_accrual_id?: string;
  interest_days?: number;
  interest_base?: string;
  interest_bank_amount?: string | null;
  /** Saldo que dejó este movimiento en SU cuenta (banco o efectivo), como en el estado de cuenta. */
  balance_after?: string | null;
  /** De qué cuenta salió o a cuál entró (docs/efectivo.md). Sin el dato: el banco. */
  account?: CashAccount;
  /** Retirar o depositar efectivo: dos movimientos con el mismo id, no son ingreso ni gasto. */
  transfer_id?: string | null;
}

export type CashAccount = "bank" | "cash";

export interface LinkedGroup {
  id: string;
  name: string;
  slug?: string;
  capital_available: number;
  /** Multas del grupo que pasaron al Fondo SOMA (docs/multas-al-fondo-soma.md); 0 sin la opción. */
  soma_fund?: number;
}

/** Una multa que entró a los Fondos de SOMA (docs/multas-al-fondo-soma.md). */
export interface SomaFundMovement {
  id: string;
  day: string;
  at: string;
  amount: number;
  memberName: string | null;
  /** Cargo que llevaba la multa (`fine` = multa congelada al suspender). */
  chargeType: string;
  via: "payment" | "savings";
  groupId: string;
  groupName: string;
  balanceAfter: number;
}

export interface Obligation {
  id: string;
  kind: MovementKind;
  frequency: string;
  amount: string;
  description: string;
  due_on: string;
  reminder_due: boolean;
  category_name?: string;
}

/** Gasto o ingreso PREVISTO. No mueve el saldo real hasta que se marca como cumplido. */
export interface Plan {
  id: string;
  kind: MovementKind;
  amount: string;
  planned_on: string;
  description: string;
  notes?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  category_color?: string | null;
  status: "planned" | "completed" | "cancelled";
  /** `payment`: un pago por realizar ya confirmado, en el historial. */
  source?: "plan" | "payment";
  transaction_id?: string | null;
  /** Monto y fecha del movimiento real, cuando se cumplió. */
  actual_amount?: string | null;
  actual_on?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
}

/** Un evento de la proyección: una planificación propia o un vencimiento de un pago por realizar. */
export interface PlanningEvent {
  id: string;
  source: "plan" | "payment";
  /** id de la planificación o del pago por realizar. */
  refId: string;
  description: string;
  /** Solo el vencimiento actual de un pago se confirma/pospone/elimina; los siguientes son previsión. */
  actionable: boolean;
  frequency?: string;
  plannedOn: string;
  /** El planificado, u hoy si la fecha ya pasó sin cumplirse. */
  appliedOn: string;
  overdue: boolean;
  kind: MovementKind;
  amount: number;
  /** Interés proyectado desde el evento anterior hasta este. */
  interestBefore: number;
  balanceAfter: number;
}

/** Respuesta de `GET /api/admin/personal/:userId/plans/projection`. Solo dinero personal. */
export interface PlanningProjection {
  today: string;
  until: string;
  maxUntil: string;
  personalBalance: number;
  plannedExpense: number;
  plannedIncome: number;
  available: number;
  projectedWithoutInterest: number;
  interest: { enabled: boolean; included: boolean; effectiveRate: number | null; groupCapital: number; fromDate: string | null; total: number; approximate: boolean };
  endBalance: number;
  lowest: { date: string; balance: number };
  firstShortfall: { date: string; balance: number } | null;
  events: PlanningEvent[];
  points: { date: string; balance: number }[];
  months: { month: string; income: number; expense: number; interest: number; endBalance: number }[];
}

export interface PersonalLoan {
  id: string;
  borrower_name: string;
  description?: string;
  original_amount: string;
  outstanding_amount: string;
  lent_on: string;
  reminder_on?: string;
  reminder_due: boolean;
  payments: { id: string; amount: string; paid_on: string; notes?: string }[];
}

export interface InterestSettings {
  enabled: boolean;
  /** Efectiva anual del tarifario del banco: la que se edita. */
  effectiveRate: number;
  /** Nominal anual derivada de la efectiva: la que entra en el cálculo diario. */
  annualRate: number;
  dayBasis: number;
  includeGroupCapital: boolean;
  startOn: string | null;
  accountLabel: string;
}

export interface InterestAccrual {
  id: string;
  accrualOn: string;
  days: number;
  personalBalance: number;
  groupCapital: number;
  baseBalance: number;
  annualRate: number;
  dayBasis: number;
  computedAmount: number;
  bankAmount: number | null;
  recordedAmount: number;
  estimated: boolean;
}

export interface InterestNext {
  accrualOn: string;
  days: number;
  estimatedAmount: number;
  baseBalance: number;
  postsAt: string;
}

export interface InterestOverview {
  settings: InterestSettings;
  rateLabel: string;
  summary: {
    monthTotal: number;
    yearTotal: number;
    lifetimeTotal: number;
    accrualCount: number;
    last: InterestAccrual | null;
    next: InterestNext | null;
  };
  accruals: InterestAccrual[];
  upcomingHolidays: { date: string; name: string }[];
}

/** Tipo de entrada de la caja de un grupo (`lib/cashStatement.ts`). */
export type GroupCashKind = "payment" | "loan" | "movement_in" | "movement_out" | "movement_recovery" | "closeout_payout" | "closeout_reversal"
  | "admin_fee_payout" | "admin_fee_reversal" | "soma_fines";

/** Fila del estado de cuenta de la cuenta (backend `account-statement.ts`). */
export type AccountRow =
  | { id: string; source: "personal"; transactionId: string; day: string; amount: number; balanceAfter: number }
  | {
      id: string; source: "group"; groupId: string; groupName: string; kind: GroupCashKind; day: string;
      title: string; detail: string | null; amount: number; balanceAfter: number;
      /** Multa de la caja al Fondo SOMA: traspaso dentro de la cuenta, no mueve el saldo. */
      transfer: boolean;
      parentId: string | null;
    };

export interface AccountStatement {
  month_start: number;
  month_end: number;
  /** Del más reciente al más antiguo; la multa va justo debajo de su pago. */
  rows: AccountRow[];
  /** Saldo de toda la cuenta al cierre de cada día, de los últimos seis meses (gráfica del Resumen). */
  history?: { date: string; balance: number }[];
}

export interface Dashboard {
  profile: {
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    opening_balance: string;
    opening_balance_date: string;
  };
  month: string;
  /** `null` si el servicio de interés falló: la pantalla debe seguir funcionando sin ese bloque. */
  interest: InterestOverview | null;
  summary: {
    income: string;
    expense: string;
    loaned: string;
    loan_recovered: string;
    pending_expenses: string;
    balance: number;
    /** Dinero propio = banco + efectivo. */
    personal_balance: number;
    bank_balance?: number;
    cash_balance?: number;
    cash_enabled?: boolean;
    linked_capital: number;
    /** Σ multas de los grupos vinculados que pasaron al Fondo SOMA. */
    soma_fund?: number;
  };
  /** Saldo personal al empezar y al cerrar el mes consultado. */
  statement?: { month_start: string | null; month_end: string | null };
  /** Lo mismo para el efectivo, si lo usa (docs/efectivo.md). */
  cash_statement?: { month_start: string | null; month_end: string | null } | null;
  /** Saldo personal al cierre de cada día con movimientos, de los últimos seis meses. */
  balance_history?: { date: string; balance: string }[];
  transactions: Transaction[];
  categories: Category[];
  linked_groups: LinkedGroup[];
  /** Multas de los grupos vinculados que pasaron al Fondo SOMA, con el saldo que dejó cada una. */
  soma_fund_movements?: SomaFundMovement[];
  /**
   * Estado de cuenta de TODA la cuenta del banco (propio + caja de los grupos vinculados + Fondos de
   * SOMA) del mes: `null` sin grupos vinculados (entonces `statement` ya es el de la cuenta).
   */
  account_statement?: AccountStatement | null;
  obligations: Obligation[];
  loans: PersonalLoan[];
  descriptions: string[];
  /** `null` si la planificación no pudo cargarse (p. ej. la migración aún no se aplicó). */
  plans: Plan[] | null;
  /** `null` si las metas no pudieron cargarse (igual que la planificación). */
  goals?: GoalsBlock | null;
}

/** Meta de ahorro: dinero APARTADO (sigue en la cuenta y ganando interés, solo queda reservado). */
export interface Goal {
  id: string;
  name: string;
  target_amount: string;
  target_on: string | null;
  movements: { id: string; kind: "deposit" | "withdrawal"; amount: string; moved_on: string; note: string | null }[];
  /** Calculado en el backend (`personal-goals.ts`). */
  plan: {
    saved: number;
    remaining: number;
    progress: number;
    achieved: boolean;
    monthsLeft: number | null;
    perMonth: number | null;
    late: boolean;
  };
}

export interface GoalsBlock {
  goals: Goal[];
  totalSaved: number;
  /** Saldo personal menos lo apartado. */
  free: number;
  /** Si el saldo bajó de lo apartado, cuánto falta para cubrirlo. */
  shortfall: number;
}

export type Tab = "summary" | "goals" | "planning" | "interest" | "receivables" | "movements" | "somaFund";

/** Acciones que la página orquesta (modales, confirmaciones, navegación). Los paneles solo las invocan. */
/** Movimientos abierto directo en Gastos o Ingresos (y, si se quiere, en una categoría). */
export interface FlowPreset {
  kind: MovementKind;
  category: string | null;
}

export interface PageActions {
  goTo: (tab: Tab) => void;
  /** Abre Movimientos filtrado en gastos o ingresos, con su total (desde «¿Cómo va tu mes?»). */
  showFlow: (kind: MovementKind, category?: string | null) => void;
  newMovement: () => void;
  /** Efectivo (docs/efectivo.md): activarlo, o retirar/depositar. */
  setupCash: () => void;
  cashTransfer: () => void;
  newLoan: () => void;
  confirmObligation: (obligation: Obligation) => void;
  postponeObligation: (obligation: Obligation) => void;
  deleteObligation: (obligation: Obligation) => void;
  loanPayment: (loan: PersonalLoan) => void;
  postponeLoan: (loan: PersonalLoan) => void;
  manageGroups: () => void;
  newPlan: (kind: MovementKind) => void;
  editPlan: (plan: Plan) => void;
  completePlan: (plan: Plan) => void;
  cancelPlan: (plan: Plan) => void;
  newGoal: () => void;
  editGoal: (goal: Goal) => void;
  moveGoal: (goal: Goal, kind: "deposit" | "withdrawal") => void;
  archiveGoal: (goal: Goal) => void;
}

export interface ProjectionMonth {
  month: string;
  interest: number;
  endBalance: number;
  businessDays: number;
  /** El primer mes cuenta solo los días que faltan. */
  partial: boolean;
}

/** Respuesta de `GET /api/admin/personal/:userId/interest/projection`. */
export interface Projection {
  baseBalance: number;
  personalBalance: number;
  groupCapital: number;
  effectiveRate: number;
  annualRate: number;
  dayBasis: number;
  monthlyDeposit: number;
  fromDate: string;
  months: ProjectionMonth[];
  totalInterest: number;
  endBalance: number;
  holidaysKnownUntil: string | null;
  /** Verdadero si el horizonte supera los feriados cargados: la cifra puede variar unos centavos. */
  approximate: boolean;
}
