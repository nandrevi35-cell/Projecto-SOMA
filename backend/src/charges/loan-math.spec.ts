import { computeLoanSplit } from './loan-math';

describe('computeLoanSplit', () => {
    it('capital plano + interés fijo sobre el monto', () => {
        // $600, 5% mensual, 4 meses
        const s = computeLoanSplit({ amount: 600, interest_rate: 5, term_months: 4 });
        expect(s.capitalPerMonth).toBe(150);
        expect(s.interestPerMonth).toBe(30);
        expect(s.totalPerMonth).toBe(180);
    });
    it('acepta strings (como vienen de pg)', () => {
        const s = computeLoanSplit({ amount: '300', interest_rate: '10', term_months: '3' });
        expect(s.capitalPerMonth).toBe(100);
        expect(s.interestPerMonth).toBe(30);
    });
    it('plazo 0 usa 1 (evita división por cero)', () => {
        const s = computeLoanSplit({ amount: 100, interest_rate: 5, term_months: 0 });
        expect(s.capitalPerMonth).toBe(100);
    });
});
