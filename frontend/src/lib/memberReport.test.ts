import { describe, expect, it } from 'vitest';
import { MemberReportData, summarizeMemberReport } from './memberReport';

describe('member report monetary separation', () => {
  it('shows settled base, separate paid fines, and internal transfers without counting them as new cash', () => {
    const report: MemberReportData = {
      charges: [
        { id: 'fee', type: 'fee', amount: '20.00', paid_amount: '12.50', fine_amount: '2.50', status: 'partial', period: '2026-01', due_date: null, paid_at: null, created_at: null, notes: null, loan_id: null },
        { id: 'fine', type: 'fine', amount: '4.00', paid_amount: '1.00', fine_amount: '0', status: 'partial', period: '2026-01', due_date: null, paid_at: null, created_at: null, notes: null, loan_id: null },
      ],
      payments: [{ id: 'allocation', charge_id: 'fee', amount: '7.50', fine_amount: '2.50', voucher_id: 'voucher', paid_at: '2026-01-20', transaction_id: null, bank_name: null }],
      transfers: [{ id: 'transfer', charge_id: 'fee', amount: '5.00', fine_amount: '0', applied_at: '2026-01-21' }],
      loans: [],
    };
    const summary = summarizeMemberReport(report);
    expect(summary.concepts.fee).toMatchObject({ billed: 20, applied: 10, pending: 10 });
    expect(summary.concepts.fine).toMatchObject({ billed: 4, applied: 1, pending: 3 });
    expect(summary.finesRegistered).toBe(6.5);
    expect(summary.finesPaid).toBe(3.5);
    expect(summary.cash).toBe(7.5);
    expect(summary.internalTransfers).toBe(5);
  });
});
