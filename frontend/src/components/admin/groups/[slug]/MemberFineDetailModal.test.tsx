// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import MemberFineDetailModal from './MemberFineDetailModal';
import type { ReportCharge, ReportPayment } from '@/lib/memberReport';

const assessment = (sourceType: string, frozenNow: number, sourceAmount: number) => ({
  base: sourceAmount, days: 7, fineType: 'step_cumulative',
  rule: { fineType: 'step_cumulative', fineInitialPercentage: 5, fineDailyPercentageStep: 10 },
  calculatedTotal: frozenNow, alreadyPaid: 0, outstanding: frozenNow, paidNow: 0, frozenNow,
  sourceType, sourceAmount, sourceDueDate: '2026-05-15T12:00:00.000Z',
  sourcePeriod: '2026-05', asOf: '2026-05-22T12:00:00.000Z', frozenPeriod: '2026-05',
});

describe('fine detail', () => {
  it('explains each origin when a frozen fine contains more than one obligation', () => {
    const charge = {
      id: 'fine-1', type: 'fine', amount: '13', paid_amount: '0', fine_amount: '0',
      period: '2026-05', due_date: '2026-05-22', source_type: 'fee',
      source_notes: 'UUID-should-not-appear',
    } as ReportCharge;
    const payments = [
      { charge_id: 'fee-1', voucher_notes: JSON.stringify({ fineAssessments: { 'fee-1': assessment('fee', 6.5, 10) } }) },
      { charge_id: 'loan-1', voucher_notes: JSON.stringify({ fineAssessments: { 'loan-1': assessment('loan_interest', 6.5, 10) } }) },
    ] as ReportPayment[];
    render(<MemberFineDetailModal selection={{ kind: 'charge', charge, payments: [], transfers: [] }} memberName="Socio" loans={[]} allPayments={payments} onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Varias obligaciones' })).toBeInTheDocument();
    expect(screen.getByText('2 obligaciones con atraso')).toBeInTheDocument();
    expect(screen.getAllByText(/7 días de atraso/)).toHaveLength(2);
    expect(screen.queryByText(/UUID-should-not-appear/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Quedó por cobrar: \$6,50/)).toHaveLength(2);
  });
});
