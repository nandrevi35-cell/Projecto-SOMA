import { describe, expect, it } from 'vitest';
import { fundChargeLabel, fundRows, fundTotals } from './closeoutFund';

describe('fondo del cierre (docs/fondo-del-cierre.md)', () => {
    const rows = fundRows([
        { userId: 'a', fullName: 'Pérez - Ana', entitlement: 150, paid: 52, remaining: 98, outstandingDebt: 0, fundDebited: 52 },
        { userId: 'b', fullName: 'Vera - Beto', entitlement: 150, paid: 150, remaining: 0, outstandingDebt: 52, fundDebited: 2 },
        { userId: 'c', fullName: 'Soto - Carla', entitlement: 0, paid: 0, remaining: 0, outstandingDebt: 0 },
    ]);

    it('separa lo descontado, lo entregado y lo que sigue en el fondo', () => {
        expect(rows[0]).toMatchObject({ debited: 52, delivered: 0, balance: 98, state: 'open' });
        expect(rows[1]).toMatchObject({ debited: 2, delivered: 148, balance: 0, state: 'done' });
        expect(rows[2].state).toBe('empty');
        expect(rows[0].bar).toEqual({ debited: 34.7, delivered: 0, balance: 65.3 });
    });

    it('suma el grupo en centavos', () => {
        expect(fundTotals(rows)).toEqual({ entitlement: 300, debited: 54, delivered: 148, balance: 98, pendingMembers: 1, doneMembers: 1 });
    });

    it('nombra cada valor como lo entiende el socio', () => {
        expect(fundChargeLabel('loan_capital', '2026-12')).toBe('Préstamo (capital) de diciembre');
        expect(fundChargeLabel('fine', '2026-11')).toBe('Multa de noviembre');
    });
});
