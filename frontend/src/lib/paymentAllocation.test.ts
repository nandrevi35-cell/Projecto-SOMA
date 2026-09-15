import { describe, it, expect } from 'vitest';
import { chargePendingMax, capAndOverflow, distributeVirtualAllocation, r2 } from './paymentAllocation';

describe('chargePendingMax', () => {
    it('pendiente = amount - (paid - fine_preservada), más la multa', () => {
        // amount 100, pagado 30 (sin multa preservada), multa 5 -> base 70 + 5 = 75
        expect(chargePendingMax({ amount: 100, paid_amount: 30, fine_amount: 0 }, 0, 5)).toBe(75);
    });

    it('un paid_amount que es solo multa preservada no reduce la base', () => {
        // liquidación de ahorro dejó paid=10 que es todo fine_amount -> base sigue 50
        expect(chargePendingMax({ amount: 50, paid_amount: 10, fine_amount: 10 }, 0, 0)).toBe(50);
    });

    it('si el cargo no se encuentra, usa el monto propuesto como base', () => {
        expect(chargePendingMax(undefined, 20, 0)).toBe(20);
    });

    it('nunca es negativo', () => {
        expect(chargePendingMax({ amount: 0, paid_amount: 10 }, 0, 0)).toBe(0);
    });
});

describe('capAndOverflow', () => {
    it('deja igual una propuesta que ya cabe en cada cargo', () => {
        const out = capAndOverflow([{ chargeId: 'c1', amount: 20, max: 100 }, { chargeId: 'c2', amount: 10, max: 50 }]);
        expect(out.map(p => p.amount)).toEqual([20, 10]);
    });

    it('topa un cargo sobre-lleno y rebalsa el excedente al siguiente con espacio', () => {
        const out = capAndOverflow([{ chargeId: 'c1', amount: 150, max: 100 }, { chargeId: 'c2', amount: 0, max: 50 }]);
        expect(out).toEqual([{ chargeId: 'c1', amount: 100, max: 100 }, { chargeId: 'c2', amount: 50, max: 50 }]);
    });

    it('el excedente que no cabe en ningún cargo se descarta (nunca fuerza un doble cobro)', () => {
        const out = capAndOverflow([{ chargeId: 'c1', amount: 150, max: 100 }, { chargeId: 'c2', amount: 50, max: 50 }]);
        expect(out.map(p => p.amount)).toEqual([100, 50]); // 50 de sobrante se descarta, no se fuerza
    });

    it('caso real: un pago de préstamo con el capital recibiendo lo que era del interés se recorrige', () => {
        // Propuesta mal repartida: $25 al capital (pendiente $20) y $5 al interés (pendiente $10).
        // El capital se topa a 20 y el $5 sobrante rebalsa al interés -> interés queda en 10.
        const out = capAndOverflow([
            { chargeId: 'capital', amount: 25, max: 20 },
            { chargeId: 'interes', amount: 5, max: 10 },
        ]);
        expect(out.find(p => p.chargeId === 'capital')!.amount).toBe(20);
        expect(out.find(p => p.chargeId === 'interes')!.amount).toBe(10);
    });

    it('no muta el array de entrada', () => {
        const input = [{ chargeId: 'c1', amount: 150, max: 100 }];
        capAndOverflow(input);
        expect(input[0].amount).toBe(150);
    });
});

describe('r2', () => {
    it('redondea a 2 decimales', () => {
        expect(r2(99.999)).toBe(100);
        expect(r2(0.1 + 0.2)).toBe(0.3);
    });
});

describe('distributeVirtualAllocation', () => {
    const charges = [
        { id: 'a', pendingBase: 10, fine: 2 },
        { id: 'b', pendingBase: 20, fine: 3 },
    ];

    it('conserva un abono parcial sin pagar todos los cargos acumulados', () => {
        expect(distributeVirtualAllocation(5, charges)).toEqual([
            { id: 'a', amount: 5, fine: 0 },
        ]);
    });

    it('pasa al siguiente cargo solo después de cubrir el anterior', () => {
        expect(distributeVirtualAllocation(17, charges)).toEqual([
            { id: 'a', amount: 12, fine: 2 },
            { id: 'b', amount: 5, fine: 0 },
        ]);
    });

    it('no distribuye más dinero que el total realmente pendiente', () => {
        expect(distributeVirtualAllocation(100, charges)).toEqual([
            { id: 'a', amount: 12, fine: 2 },
            { id: 'b', amount: 23, fine: 3 },
        ]);
    });
});
