import { describe, expect, it } from 'vitest';
import { savingsPaymentAmount } from './SavingsPaymentsList';

describe('savingsPaymentAmount', () => {
    it('suma lo que subió cada cargo pagado con ahorro', () => {
        expect(savingsPaymentAmount({
            id: 'a', performed_at: '', undone_at: null,
            snapshot: { kind: 'pay_with_savings', chargeChanges: [
                { paidAmountBefore: 0, paidAmountAfter: 200 },
                { paidAmountBefore: 5.78, paidAmountAfter: 16.28 },
            ] },
        })).toBe(210.5);
    });
});
