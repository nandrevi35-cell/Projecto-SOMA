import { availableFeeSavings, savingsPaymentBlocker } from './liquidity-savings';

describe('pagar un egreso con el ahorro de un socio', () => {
    const base = { cycleYear: 2026, capitalBooks: false, closeoutStatus: null as string | null };

    it('solo desde diciembre del ciclo, en hora de Ecuador', () => {
        // 30/11 a las 23:00 en Ecuador ya es 1/12 en UTC: todavía no.
        expect(savingsPaymentBlocker({ ...base, now: new Date('2026-12-01T04:00:00Z') })).toMatch(/desde diciembre de 2026/);
        expect(savingsPaymentBlocker({ ...base, now: new Date('2026-12-01T05:00:00Z') })).toBeNull();
        expect(savingsPaymentBlocker({ ...base, now: new Date('2027-01-05T15:00:00Z') })).toBeNull();
        expect(savingsPaymentBlocker({ ...base, now: new Date('2026-06-05T15:00:00Z') })).not.toBeNull();
    });

    it('nunca con el cierre aprobado ni con bolsas de capital', () => {
        const dec = new Date('2026-12-13T15:00:00Z');
        expect(savingsPaymentBlocker({ ...base, closeoutStatus: 'frozen', now: dec })).toMatch(/aprobado/);
        expect(savingsPaymentBlocker({ ...base, closeoutStatus: 'draft', now: dec })).toBeNull();
        expect(savingsPaymentBlocker({ ...base, capitalBooks: true, now: dec })).toMatch(/bolsas de capital/);
    });

    it('el disponible resta la gestión cubierta y lo ya usado, en centavos y sin bajar de 0', () => {
        expect(availableFeeSavings(220, 0.5, 90)).toBe(129.5);
        expect(availableFeeSavings(0.3, 0.1, 0.2)).toBe(0);
        expect(availableFeeSavings(20, 0, 30)).toBe(0);
    });
});
