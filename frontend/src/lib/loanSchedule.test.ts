import { describe, expect, it } from 'vitest';
import { buildLoanSchedule, loanPeriodsFrom, maxLoanTermForCycle, periodShortLabel } from './loanSchedule';

describe('buildLoanSchedule', () => {
    const from = new Date(2026, 5, 10); // 10 de junio

    it('reparte el capital en centavos y la última cuota absorbe el redondeo', () => {
        const plan = buildLoanSchedule({ amount: 100, ratePercent: 5, termMonths: 3, from });
        expect(plan.rows.map((r) => r.capital)).toEqual([33.33, 33.33, 33.34]);
        expect(plan.rows.map((r) => r.interest)).toEqual([5, 5, 5]);
        expect(plan.rows.map((r) => r.period)).toEqual(['2026-07', '2026-08', '2026-09']);
        expect(plan.monthly).toBe(38.33);
        expect(plan.totalInterest).toBe(15);
        expect(plan.total).toBe(115);
    });

    it('el interés de medio centavo se redondea hacia arriba, igual que el backend', () => {
        // 14.30 * 5 % = 0.715 -> 0.72 (Math.round(x * 100) / 100 daría 0.71)
        const plan = buildLoanSchedule({ amount: 14.3, ratePercent: 5, termMonths: 1, from });
        expect(plan.rows[0]).toMatchObject({ capital: 14.3, interest: 0.72, total: 15.02 });
    });

    it('sin monto o plazo no hay plan', () => {
        expect(buildLoanSchedule({ amount: 0, ratePercent: 5, termMonths: 3, from }).rows).toEqual([]);
        expect(buildLoanSchedule({ amount: 100, ratePercent: 5, termMonths: 0, from }).rows).toEqual([]);
    });
});

describe('plazos dentro del ciclo', () => {
    it('cuenta desde el mes siguiente hasta diciembre', () => {
        expect(maxLoanTermForCycle(2026, new Date(2026, 5, 10))).toBe(6);
        expect(maxLoanTermForCycle(2026, new Date(2026, 10, 30))).toBe(1);
        expect(maxLoanTermForCycle(2026, new Date(2026, 11, 1))).toBe(0);
        expect(maxLoanTermForCycle(2027, new Date(2026, 11, 1))).toBe(12);
        expect(maxLoanTermForCycle(undefined, new Date(2026, 11, 1))).toBe(Infinity);
    });

    it('los períodos cruzan de año', () => {
        expect(loanPeriodsFrom(new Date(2026, 10, 5), 3)).toEqual(['2026-12', '2027-01', '2027-02']);
        expect(periodShortLabel('2027-01')).toBe('Ene 2027');
    });
});
