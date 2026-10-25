import { describe, it, expect } from 'vitest';
import { computeGroupGlobalSummary, computeLoanChargesMonthly, computeMonthlyCashFlow } from './groupPageDerived';
import type { Fee } from './types';

// Los cálculos derivados de la página de grupo eran cuerpos de useMemo dentro de
// useGroupPageLogic; ahora son funciones puras y se pueden probar sin React.
const fee = (partial: Partial<Fee>): Fee => ({ id: Math.random().toString(36).slice(2), ...partial } as unknown as Fee);
const at = (y: number, m0: number, d: number) => new Date(y, m0, d, 12).toISOString();

describe('computeLoanChargesMonthly', () => {
    it('devuelve solo cuotas de préstamo del mes elegido', () => {
        const fees = [
            fee({ type: 'loan_capital', period: '2026-10' }),
            fee({ type: 'loan_interest', period: '2026-10' }),
            fee({ type: 'loan_capital', period: '2026-11' }),
            fee({ type: 'fee', period: '2026-10' }),
        ];
        const result = computeLoanChargesMonthly({ fees, selectedLoanMonthDate: new Date(2026, 9, 15) });
        expect(result.map(f => `${f.type}:${f.period}`)).toEqual(['loan_capital:2026-10', 'loan_interest:2026-10']);
    });
});

describe('computeMonthlyCashFlow', () => {
    it('suma lo efectivamente cobrado en el mes por tipo, según la fecha de pago', () => {
        const fees = [
            fee({ type: 'fee', paid_amount: '20', paid_at: at(2026, 9, 3) }),
            fee({ type: 'agasajo', paid_amount: '20', paid_at: at(2026, 9, 28) }),
            fee({ type: 'adminFee', paid_amount: '0.5', paid_at: at(2026, 9, 15) }),
            fee({ type: 'fee', paid_amount: '20', paid_at: at(2026, 10, 1) }), // otro mes
            fee({ type: 'fee', paid_amount: '20' }), // sin fecha de pago
        ];
        expect(computeMonthlyCashFlow({ fees, selectedMonthDate: new Date(2026, 9, 10) }))
            .toEqual({ fee: 20, agasajo: 20, adminFee: 0.5 });
    });
});

describe('computeGroupGlobalSummary', () => {
    const config = { fees: { fineType: 'fixed', fineAmount: 2 } };

    it('separa base y multa cobradas, e incluye la multa congelada (type=fine) en multas', () => {
        const fees = [
            fee({ type: 'fee', status: 'paid', amount: '20', paid_amount: '22', fine_amount: '2', due_date: at(2026, 0, 15) }),
            fee({ type: 'fine', status: 'paid', amount: '3', paid_amount: '3', fine_amount: '0', due_date: at(2026, 1, 15) }),
        ];
        const summary = computeGroupGlobalSummary({ fees, groupConfig: config, loans: [], currentTime: new Date(2026, 9, 24) });
        expect(summary.paid.total).toBe(25);
        expect(summary.paid.fees.amount).toBe(20);
        expect(summary.paid.fines.amount).toBe(5);
        expect(summary.paid.fines.count).toBe(2);
    });

    it('la deuda pendiente vencida suma su multa en vivo', () => {
        const fees = [fee({ type: 'fee', status: 'pending', amount: '20', paid_amount: '0', fine_amount: '0', due_date: at(2026, 8, 15) })];
        const summary = computeGroupGlobalSummary({ fees, groupConfig: config, loans: [], currentTime: new Date(2026, 9, 24) });
        expect(summary.pending.fees.amount).toBe(20);
        expect(summary.pending.fines.amount).toBe(2);
        expect(summary.pending.total).toBe(22);
    });
});
