import { fundPayable, planFundDebit } from './closeout-fund';

describe('fondo del cierre (docs/fondo-del-cierre.md)', () => {
    const charges = [
        { id: 'b', type: 'loan_interest', period: '2026-12', dueDate: '2026-12-12', pendingBase: 5, fine: 0 },
        { id: 'a', type: 'loan_capital', period: '2026-11', dueDate: '2026-11-12', pendingBase: 100, fine: 2.5 },
        { id: 'c', type: 'adminFee', period: '2026-12', dueDate: '2026-12-12', pendingBase: 1, fine: 0 },
    ];

    it('paga del más antiguo al más nuevo, cada uno con su multa al día', () => {
        const plan = planFundDebit(charges, 20_000);
        expect(plan.items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
        expect(plan.items[0]).toMatchObject({ amount: 102.5, fine: 2.5 });
        expect(plan.total).toBe(108.5);
        expect(plan.owed).toBe(108.5);
    });

    it('si no alcanza, el último queda parcial: primero su multa, luego la base', () => {
        const plan = planFundDebit(charges, 10_400);
        expect(plan.items).toEqual([
            { id: 'a', type: 'loan_capital', period: '2026-11', amount: 102.5, fine: 2.5 },
            { id: 'b', type: 'loan_interest', period: '2026-12', amount: 1.5, fine: 0 },
        ]);
        expect(plan.total).toBe(104);
        expect(planFundDebit(charges, 200).items).toEqual([{ id: 'a', type: 'loan_capital', period: '2026-11', amount: 2, fine: 2 }]);
    });

    it('con el fondo vacío no paga nada; cuotas, agasajo y ahorro extra no se pagan con él', () => {
        expect(planFundDebit(charges, 0)).toMatchObject({ items: [], total: 0 });
        expect(['fee', 'agasajo', 'extra_savings'].map(fundPayable)).toEqual([false, false, false]);
        expect(['loan_capital', 'loan_interest', 'loan_payment', 'adminFee', 'fine', 'extra_activity'].every(fundPayable)).toBe(true);
    });
});
