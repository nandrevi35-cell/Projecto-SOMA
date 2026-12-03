import { describe, expect, it } from 'vitest';
import { distributeLiquidityPayment } from './liquidityPayment';

// El caso de la captura: tres egresos pendientes de una persona ($100 de octubre, $10 de
// noviembre, $40 de diciembre) y uno ya pagado.
const mami = [
    { id: 'dic', amount: '40.00', paid_amount: '0', date: '2026-12-01T19:34:00Z' },
    { id: 'pagado', amount: '10.00', paid_amount: '10.00', date: '2026-12-01T19:34:00Z' },
    { id: 'nov', amount: '10.00', paid_amount: '0', date: '2026-11-24T14:58:00Z' },
    { id: 'oct', amount: '100.00', paid_amount: '0', date: '2026-10-27T20:08:00Z' },
];

describe('distributeLiquidityPayment', () => {
    it('abona primero la deuda más antigua', () => {
        expect(distributeLiquidityPayment(mami, 50)).toEqual({
            shares: [{ id: 'oct', amount: 50, remaining: 50 }],
            applied: 50, pending: 150, excess: 0,
        });
    });

    it('cuando cubre una deuda pasa el resto a la siguiente', () => {
        const plan = distributeLiquidityPayment(mami, 105.5);
        expect(plan.shares).toEqual([
            { id: 'oct', amount: 100, remaining: 0 },
            { id: 'nov', amount: 5.5, remaining: 4.5 },
        ]);
        expect(plan.applied).toBe(105.5);
    });

    it('sin monto paga todo lo pendiente y nunca toca lo ya pagado', () => {
        const plan = distributeLiquidityPayment(mami, 0);
        expect(plan.shares.map((s) => [s.id, s.amount])).toEqual([['oct', 100], ['nov', 10], ['dic', 40]]);
        expect(plan).toMatchObject({ applied: 150, excess: 0 });
    });

    it('un abono parcial previo cuenta: solo se debe lo que falta', () => {
        const plan = distributeLiquidityPayment([{ id: 'a', amount: 30, paid_amount: 12.7, date: '2026-01-01' }, { id: 'b', amount: 5, paid_amount: 0, date: '2026-02-01' }], 20);
        expect(plan.shares).toEqual([{ id: 'a', amount: 17.3, remaining: 0 }, { id: 'b', amount: 2.7, remaining: 2.3 }]);
    });

    it('si el monto pasa de lo pendiente lo reporta como exceso', () => {
        expect(distributeLiquidityPayment(mami, 160)).toMatchObject({ applied: 150, excess: 10 });
    });

    it('a igual fecha desempata por orden de registro', () => {
        const plan = distributeLiquidityPayment([
            { id: 'z', amount: 10, paid_amount: 0, date: '2026-05-01', created_at: '2026-05-01T10:00:00Z' },
            { id: 'y', amount: 10, paid_amount: 0, date: '2026-05-01', created_at: '2026-05-01T09:00:00Z' },
        ], 10);
        expect(plan.shares).toEqual([{ id: 'y', amount: 10, remaining: 0 }]);
    });

    it('suma en centavos sin errores de flotante', () => {
        const plan = distributeLiquidityPayment([
            { id: 'a', amount: 0.1, paid_amount: 0, date: '2026-01-01' },
            { id: 'b', amount: 0.2, paid_amount: 0, date: '2026-01-02' },
        ], 0.3);
        expect(plan).toMatchObject({ applied: 0.3, pending: 0.3, excess: 0 });
    });
});
