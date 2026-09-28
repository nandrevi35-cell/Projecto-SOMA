import { describe, expect, it } from 'vitest';
import { calendarDaysLate, currentFineReconstruction, legacyFineOrigin, readableChargeNote, storedFineAssessment, storedFineRule } from './fineHistory';
import type { ReportPayment } from './memberReport';

describe('historical fine explanation', () => {
  it('counts calendar days without shifting the recorded payment date', () => {
    expect(calendarDaysLate('2026-05-15T00:00:00.000Z', '2026-05-22T00:00:00.000Z')).toBe(7);
    expect(calendarDaysLate('2026-05-15', '2026-05-15')).toBe(0);
  });

  it('shows a step formula only when the current configuration reproduces the recorded fine', () => {
    const input = { charge: { type: 'loan_interest', amount: '10', due_date: '2026-05-15', loan_id: null }, loans: [], asOf: '2026-05-22', groupConfig: { loans: { fineType: 'step_cumulative', fineInitialPercentage: 5, fineDailyPercentageStep: 10 } } };
    const matching = currentFineReconstruction({ ...input, recorded: 6.5 });
    expect(matching?.days).toBe(7);
    expect(matching?.rule).toContain('6 días');
    expect(matching?.expected).toBe(6.5);
    expect(currentFineReconstruction({ ...input, recorded: 5.5 })).toBeNull();
  });

  it('keeps internal loan identifiers out of the member-facing explanation', () => {
    expect(readableChargeNote('Interés 3/4 - Préstamo ddb8e87d-00b3-4bdc-8222-a9118ac609c0')).toBe('Cuota 3 de 4 del préstamo');
    expect(legacyFineOrigin('Multa congelada al pagar cargo vencido (loan_interest, 2026-08)')).toEqual({ type: 'loan_interest', period: '2026-08' });
  });

  it('reads the preserved calculation for the selected obligation in a shared voucher', () => {
    const assessment = {
      base: 10, days: 7, fineType: 'step_cumulative',
      rule: { fineType: 'step_cumulative', fineInitialPercentage: 5, fineDailyPercentageStep: 10 },
      calculatedTotal: 6.5, alreadyPaid: 0, outstanding: 6.5, paidNow: 0, frozenNow: 6.5,
      sourceType: 'fee', sourceAmount: 10, sourceDueDate: '2026-05-15T12:00:00.000Z',
      sourcePeriod: '2026-05', asOf: '2026-05-22T12:00:00.000Z', frozenPeriod: '2026-05',
    };
    const payment = { charge_id: 'fee-1', voucher_notes: JSON.stringify({ fineAssessments: { 'fee-1': assessment, 'fee-2': { ...assessment, base: 20 } } }) } as ReportPayment;
    expect(storedFineAssessment(payment)).toEqual(assessment);
    expect(storedFineRule(assessment)).toContain('6 días');
    expect(storedFineAssessment({ ...payment, charge_id: 'fee-3' })).toBeNull();
  });
});
