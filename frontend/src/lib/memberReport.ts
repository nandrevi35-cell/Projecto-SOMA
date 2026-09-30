export interface ReportCharge {
    rules_config?: Record<string, any>;
  id: string;
  type: string;
  amount: string | number;
  paid_amount: string | number | null;
  fine_amount: string | number | null;
  status: string;
  period: string | null;
  due_date: string | null;
  paid_at: string | null;
  created_at: string | null;
  notes: string | null;
  loan_id: string | null;
  source_charge_id?: string | null;
  source_type?: string | null;
  source_period?: string | null;
  source_amount?: string | number | null;
  source_due_date?: string | null;
  source_paid_at?: string | null;
  source_notes?: string | null;
  source_loan_id?: string | null;
}

export interface ReportPayment {
  id: string;
  charge_id: string;
  amount: string | number;
  fine_amount: string | number | null;
  voucher_id: string;
  paid_at: string;
  transaction_id: string | null;
  bank_name: string | null;
  voucher_notes?: string | null;
  voucher_amount?: string | number | null;
  voucher_url?: string | null;
  intake_id?: string | null;
  origin_name?: string | null;
  destination_name?: string | null;
}

export interface ReportTransfer {
  id: string;
  charge_id: string;
  amount: string | number;
  fine_amount: string | number | null;
  applied_at: string;
}

export interface ReportLoan {
  id: string;
  amount: string | number;
  original_amount: string | number | null;
  interest_rate: string | number;
  term_months: number;
  status: string;
  effective_status: string;
  created_at: string;
  notes: string | null;
}

export interface MemberReportData {
  charges: ReportCharge[];
  payments: ReportPayment[];
  transfers: ReportTransfer[];
  loans: ReportLoan[];
}

export type ReportConcept = 'fee' | 'agasajo' | 'admin' | 'loan' | 'fine' | 'extra';

export const conceptForReport = (type: string): ReportConcept => {
  if (type === 'fee' || type === 'Cuota') return 'fee';
  if (type === 'agasajo' || type === 'Agasajo') return 'agasajo';
  if (type === 'adminFee' || type === 'admin_fee') return 'admin';
  if (type === 'fine') return 'fine';
  if (['loan_capital', 'loan_interest', 'loan_payment'].includes(type)) return 'loan';
  return 'extra';
};

const cents = (value: string | number | null | undefined) => Math.round((Number(value) || 0) * 100);

// Base y multa se separan según los importes guardados en el cargo. El total de caja
// sale de voucher_allocations; los traspasos internos son un movimiento distinto.
export function summarizeMemberReport(data: MemberReportData) {
  const concepts = Object.fromEntries(
    (['fee', 'agasajo', 'admin', 'loan', 'fine', 'extra'] as ReportConcept[]).map(key => [key, { billed: 0, applied: 0, pending: 0, count: 0 }]),
  ) as Record<ReportConcept, { billed: number; applied: number; pending: number; count: number }>;
  let attachedFinePaid = 0;
  for (const charge of data.charges) {
    const key = conceptForReport(charge.type);
    const billed = cents(charge.amount);
    const fine = cents(charge.fine_amount);
    const applied = Math.min(billed, Math.max(0, cents(charge.paid_amount) - (key === 'fine' ? 0 : fine)));
    concepts[key].billed += billed;
    concepts[key].applied += applied;
    concepts[key].pending += Math.max(0, billed - applied);
    concepts[key].count++;
    if (key !== 'fine') attachedFinePaid += fine;
  }
  const cashCents = data.payments.reduce((sum, payment) => sum + cents(payment.amount), 0);
  const cashFineCents = data.payments.reduce((sum, payment) => sum + cents(payment.fine_amount), 0);
  const transferCents = data.transfers.reduce((sum, transfer) => sum + cents(transfer.amount), 0);
  return {
    concepts: Object.fromEntries(Object.entries(concepts).map(([key, value]) => [key, {
      billed: value.billed / 100, applied: value.applied / 100,
      pending: value.pending / 100, count: value.count,
    }])) as typeof concepts,
    cash: cashCents / 100,
    cashFines: cashFineCents / 100,
    internalTransfers: transferCents / 100,
    finesRegistered: (concepts.fine.billed + attachedFinePaid) / 100,
    finesPaid: (concepts.fine.applied + attachedFinePaid) / 100,
    loansActive: data.loans.filter(loan => !['paid', 'completed', 'cancelled', 'rejected'].includes(loan.effective_status)).length,
    loansCompleted: data.loans.filter(loan => ['paid', 'completed'].includes(loan.effective_status)).length,
  };
}
