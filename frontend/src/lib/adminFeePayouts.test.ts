import { describe, expect, it } from 'vitest';
import { cycleMonths, deliveredTotal, itemState, nextCutDay, payoutOutstanding, payoutSegments, periodLabel, type AdminFeePayout, type AdminFeePayoutItem } from './adminFeePayouts';

const item = (over: Partial<AdminFeePayoutItem>): AdminFeePayoutItem => ({
    id: 'i', chargeId: 'c', userId: 'u', fullName: 'Pérez - Ana', amount: 0.5, paidBefore: 0, fromFee: 0, fromAgasajo: 0, fromFund: 0,
    outstanding: 0, outstandingSavings: 0, outstandingFund: 0, ...over,
});

const payout = (over: Partial<AdminFeePayout>): AdminFeePayout => ({
    id: 'p', period: '2027-01', total: 1.5, paid: 0.5, coveredSavings: 0.7, coveredFund: 0.3, paidOn: '2027-01-13', createdAt: '2027-01-13T13:00:00Z',
    reversedAt: null, reverseReason: null, recipientName: 'Andrade - Nixon', items: [], ...over,
});

describe('pago de gestión al administrador', () => {
    it('nombra el mes y lista los meses del ciclo', () => {
        expect(periodLabel('2027-01')).toBe('enero 2027');
        expect(cycleMonths(2027)[11]).toEqual({ value: '2027-12', label: 'Diciembre 2027' });
    });

    it('el corte es el día siguiente al vencimiento en Ecuador', () => {
        // Vence el 12/01 a las 23:59:59 de Ecuador = 13/01 04:59:59 UTC.
        expect(nextCutDay('2027-01-13T04:59:59.999Z')).toBe('2027-01-13');
        expect(nextCutDay('2027-01-31T04:59:59.999Z')).toBe('2027-01-31');
        expect(nextCutDay('2027-12-13T04:59:59.999Z')).toBe('2027-12-13');
        expect(nextCutDay(null)).toBeNull();
    });

    it('reparte el total entre pagado, ahorro y grupo sin perder centavos', () => {
        const segments = payoutSegments(payout({}));
        expect(segments.map((s) => s.key)).toEqual(['paid', 'savings', 'fund']);
        expect(segments.reduce((sum, s) => sum + s.pct, 0)).toBeCloseTo(100, 6);
        expect(payoutSegments(payout({ total: 1, paid: 1, coveredSavings: 0, coveredFund: 0 })).map((s) => s.key)).toEqual(['paid']);
    });

    it('distingue quién pagó a tiempo, quién la debe y quién la pagó después', () => {
        expect(itemState(item({ paidBefore: 0.5 }))).toBe('paid');
        expect(itemState(item({ fromFee: 0.5, outstanding: 0.5, outstandingSavings: 0.5 }))).toBe('owing');
        expect(itemState(item({ fromFee: 0.5, outstanding: 0 }))).toBe('repaid');
    });

    it('lo pendiente y lo entregado ignoran las liquidaciones revertidas', () => {
        const items = [item({ outstanding: 0.5 }), item({ outstanding: 0.25 }), item({ paidBefore: 0.5 })];
        expect(payoutOutstanding(payout({ items }))).toEqual({ amount: 0.75, members: 2 });
        expect(payoutOutstanding(payout({ items, reversedAt: '2027-01-20T00:00:00Z' }))).toEqual({ amount: 0, members: 0 });
        expect(deliveredTotal([payout({ total: 0.1 }), payout({ total: 0.2 }), payout({ total: 5, reversedAt: 'x' })])).toBe(0.3);
    });
});
