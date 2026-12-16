// Forma de GET /api/mobile/member/groups/:slug (frontend/src/lib/mobileMemberView.ts).
// El servidor calcula todo el dinero; la app solo lo dibuja.
export type MonthState = "none" | "paid" | "partial" | "overdue" | "upcoming";
export type ChargeLine = {
  id: string;
  concept: string;
  label: string;
  color: string;
  period: string;
  dueDay: string;
  amount: number;
  pendingBase: number;
  fine: number;
  daysOverdue: number;
  partial: boolean;
  status: string;
};
export type CompositionPart = { key: string; label: string; color: string; amount: number };
export type DueGroup = { key: string; overdue: boolean; dueDay: string | null; total: number; composition: CompositionPart[]; lines: ChargeLine[] };
export type PaidGroup = {
  key: string;
  day: string | null;
  period: string;
  total: number;
  lines: { id: string; concept: string; label: string; color: string; amount: number; fine: number; partial: boolean; period: string }[];
};
export type Month = {
  index: number;
  period: string;
  state: MonthState;
  total: number;
  paid: number;
  pending: number;
  lines: { id: string; label: string; color: string; amount: number; paid: number; pending: number; status: string }[];
};
export type MemberLoan = {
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
  installments: { period: string; label: string; dueDay: string; capital: number; interest: number; total: number; pending: number; status: string }[];
};
export type GroupRule = { key: string; badge: string; title: string; text: string };
export type MemberCloseout = {
  year: number;
  entitlement: number;
  paid: number;
  remaining: number;
  deliveredPct: number;
  lines: { key: string; label: string; amount: number; color: string }[];
  interestLines: string[];
  payouts: { amount: number; paidAt: string; method: string }[];
};
export type MemberGroupView = {
  group: { id: string; name: string; slug: string; cycleYear: number; memberCount: number };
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
    groups: DueGroup[];
  };
  paid: PaidGroup[];
  year: number;
  months: Month[];
  loans: MemberLoan[];
  rules: GroupRule[];
  roster: { id: string; name: string; status: string }[];
  closeout: MemberCloseout | null;
};
