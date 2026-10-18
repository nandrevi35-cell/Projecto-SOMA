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
}

export interface LinkedGroup {
  id: string;
  name: string;
  slug?: string;
  capital_available: number;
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
    personal_balance: number;
    linked_capital: number;
  };
  transactions: Transaction[];
  categories: Category[];
  linked_groups: LinkedGroup[];
  obligations: Obligation[];
  loans: PersonalLoan[];
  descriptions: string[];
}

export type Tab = "summary" | "interest" | "payables" | "receivables" | "movements";

/** Acciones que la página orquesta (modales, confirmaciones, navegación). Los paneles solo las invocan. */
export interface PageActions {
  goTo: (tab: Tab) => void;
  newMovement: () => void;
  newObligation: () => void;
  newLoan: () => void;
  confirmObligation: (obligation: Obligation) => void;
  postponeObligation: (obligation: Obligation) => void;
  deleteObligation: (obligation: Obligation) => void;
  loanPayment: (loan: PersonalLoan) => void;
  postponeLoan: (loan: PersonalLoan) => void;
  manageGroups: () => void;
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
