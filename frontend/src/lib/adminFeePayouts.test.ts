import { describe, expect, it } from 'vitest';
import { backfillMonths, backfillWarning, cycleMonths, defaultSince, deliveredTotal, itemState, nextCutDay, payoutOutstanding, payoutSegments, periodLabel, type AdminFeePayout, type AdminFeePayoutItem } from './adminFeePayouts';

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

    it('el mes por defecto es el mes en curso, no enero, cuando el ciclo ya empezó', () => {
        expect(defaultSince(2027, '2026-12-07')).toBe('2027-01');
        expect(defaultSince(2026, '2026-12-07')).toBe('2026-12');
        expect(defaultSince(2026, '2027-02-01')).toBe('2026-12');
    });

    it('avisa de los meses ya vencidos que entregaría el próximo corte', () => {
        expect(backfillMonths('2027-01', '2026-12-07', 2027)).toEqual([]);
        expect(backfillMonths('2026-12', '2026-12-07', 2026)).toEqual([]);
        expect(backfillMonths('2026-09', '2026-12-07', 2026)).toEqual(['2026-09', '2026-10', '2026-11']);
        expect(backfillMonths('2026-09', '2026-12-07', 2026, ['2026-10', '2026-11'])).toEqual(['2026-09']);
        expect(backfillMonths('2026-01', '2027-01-15', 2026)).toHaveLength(12);
        expect(backfillMonths('2026-12', '2027-01-02', 2026)).toEqual(['2026-12']);
        expect(backfillWarning(['2026-09', '2026-10', '2026-11'])).toContain('la gestión de septiembre 2026, octubre 2026 y noviembre 2026, que ya venció');
        expect(backfillWarning(['2026-11'])).toContain('la gestión de noviembre 2026, que ya venció');
        expect(backfillWarning(backfillMonths('2026-01', '2026-12-07', 2026))).toContain('la gestión de 11 meses (enero 2026 a noviembre 2026)');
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
