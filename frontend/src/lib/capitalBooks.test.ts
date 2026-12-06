import { describe, expect, it } from 'vitest';
import { bucketColumns, jarLayers, memberBars, memberStory, money, ringSegments, splitFullName, withdrawalSplit, type BucketMoney } from './capitalBooks';
import { externalSalePayload, extraSavingsDepositPayload, extraSavingsSettingsPayload, withdrawalActionPayload, withdrawalRequestPayload } from './apiPayloads';

const b = (free: number, lent: number, earned: number): BucketMoney => ({ contributed: 0, funded: 0, capitalReturned: 0, earned, free, lent });

// Ejemplo de docs/ahorro-extra.md §6: Ana después del préstamo y del chancho.
const ana = { fee: b(39.83, 32.82, 12.65), agasajo: b(24.38, 43.75, 8.13), extra: b(246.43, 75, 21.43) };

describe('geometría de las bolsas', () => {
    it('la dona reparte la circunferencia en proporción y encadena los desfases', () => {
        const segs = ringSegments([{ key: 'a', value: 75 }, { key: 'b', value: 25 }], 10);
        const c = 2 * Math.PI * 10;
        expect(Number(segs[0].dash.split(' ')[0])).toBeCloseTo(c * 0.75, 1);
        expect(Number(segs[1].offset)).toBeCloseTo(-c * 0.75, 1);
        expect(segs[1].share).toBe(0.25);
    });

    it('cada columna separa lo propio, la ganancia y lo que está afuera', () => {
        const [fee] = bucketColumns({ fee: b(159.36, 131.25, 50.61), agasajo: b(73.14, 131.25, 24.39), extra: b(287.5, 87.5, 25) }, 180);
        expect(fee).toMatchObject({ bucket: 'fee', own: 108.75, earned: 50.61, lent: 131.25 });
        expect(fee.total).toBeCloseTo(290.61, 2);
    });

    it('las barras de socios se ordenan por total y miden contra el mayor', () => {
        const rows = memberBars([
            { userId: 'd', name: 'Diego', status: 'active', openWithdrawal: false, buckets: { fee: b(39.84, 32.81, 12.65), agasajo: b(0, 0, 0), extra: b(0, 0, 0) } },
            { userId: 'a', name: 'Ana', status: 'active', openWithdrawal: true, buckets: ana },
        ]);
        expect(rows.map((r) => r.name)).toEqual(['Ana', 'Diego']);
        expect(rows[0]).toMatchObject({ total: 462.21, free: 310.64, earned: 42.21, widthPct: 100 });
        expect(rows[1].widthPct).toBeCloseTo((72.65 / 462.21) * 100, 1);
        expect(rows[1].segments.map((x) => x.amount)).toEqual([72.65, 0, 0]);
        expect(rows[0].segments.reduce((sum, x) => sum + x.pct, 0)).toBeCloseTo(100, 6);
    });

    it('separa apellidos y nombres del nombre completo', () => {
        expect(splitFullName('Andrade Vélez - Nixon Josué')).toEqual({ surnames: 'Andrade Vélez', givenNames: 'Nixon Josué' });
        expect(splitFullName('SOMA')).toEqual({ surnames: 'SOMA', givenNames: '' });
    });

    it('la vasija se llena con lo libre y deja vacío lo prestado', () => {
        const jar = jarLayers(ana, 100);
        expect(jar.total).toBeCloseTo(462.21, 2);
        expect(jar.fillPct).toBeCloseTo((310.64 / 462.21) * 100, 1);
        expect(jar.layers.map((l) => l.bucket)).toEqual(['fee', 'agasajo', 'extra']);
    });

    it('un retiro se parte en lo que se entrega en el corte y lo que espera', () => {
        expect(withdrawalSplit({ approvedAmount: 280, requestedAmount: 280, delivered: 0 }, 246.43)).toMatchObject({ remaining: 280, now: 246.43, waiting: 33.57 });
        expect(withdrawalSplit({ approvedAmount: 280, requestedAmount: 280, delivered: 246.43 }, 50)).toMatchObject({ remaining: 33.57, now: 33.57, waiting: 0 });
        expect(withdrawalSplit({ approvedAmount: null, requestedAmount: 100, delivered: 0 }, 0)).toMatchObject({ now: 0, waiting: 100 });
    });
});

describe('historia del dinero del socio', () => {
    it('ordena depósitos, salidas y regresos sin nombrar a nadie', () => {
        const story = memberStory([
            { kind: 'activity', date: '2027-04-12T15:00:00Z', title: 'Chancho', principal: 200, myFunded: 84.42, myPercent: 42.2, myCapitalReturned: 84.42, myEarned: 42.21, finished: true },
            { kind: 'loan', date: '2027-04-10T15:00:00Z', title: 'Préstamo a un socio', principal: 350, myFunded: 151.57, myPercent: 43.3, myCapitalReturned: 0, myEarned: 0, finished: false },
        ], [{ id: 'v1', amount: 200, date: '2027-03-20T15:00:00Z' }]);
        expect(story.map((s) => s.tone)).toEqual(['in', 'out', 'pending', 'out', 'gain']);
        expect(story[1].what).toBe('Salió a un préstamo de $350 (pusiste el 43 %)');
        expect(story[4]).toMatchObject({ what: 'Volvió completo y con ganancia', amount: '+$42.21' });
    });

    it('incluye las entregas de retiros, en su fecha', () => {
        const story = memberStory([], [{ id: 'v1', amount: 300, date: '2027-03-20T15:00:00Z' }], [{
            id: 'w1', requestedAmount: 280, approvedAmount: 280, status: 'approved', reason: null, decisionNote: null,
            createdAt: '2027-05-02T15:00:00Z', delivered: 246.43, remaining: 33.57, nextCutDate: '2027-06-16T04:59:59Z',
            deliveries: [{ amount: 246.43, deliveredAt: '2027-05-15T17:00:00Z' }],
        }]);
        expect(story.map((s) => [s.tone, s.amount])).toEqual([['in', '+$300.00'], ['out', '−$246.43']]);
        expect(story[1].what).toBe('Te entregamos parte de tu ahorro extra');
    });

    it('formatea dinero con miles y signo', () => {
        expect(money(1234.5)).toBe('$1,234.50');
        expect(money(-3)).toBe('−$3.00');
    });
});

describe('cuerpos del ahorro extra (DTOs estrictos)', () => {
    it('el depósito manda solo campos del DTO y omite los vacíos', () => {
        expect(extraSavingsDepositPayload({ userId: 'u1', amount: '50', transactionId: ' ', bankName: 'Pichincha', extra: 1 } as never))
            .toEqual({ userId: 'u1', amount: 50, bankName: 'Pichincha' });
    });

    it('cada acción de retiro manda su forma exacta', () => {
        expect(withdrawalActionPayload('approve', { amount: '', note: '' })).toEqual({});
        expect(withdrawalActionPayload('approve', { amount: 200, note: ' ok ' })).toEqual({ amount: 200, note: 'ok' });
        expect(withdrawalActionPayload('reject', { reason: ' sin fondos ', amount: 3 })).toEqual({ reason: 'sin fondos' });
        expect(withdrawalActionPayload('deliver', { amount: 10, method: 'bitcoin', idempotencyKey: 'k' })).toEqual({ amount: 10, method: 'cash', idempotencyKey: 'k' });
        expect(withdrawalActionPayload('cancel', { anything: 1 })).toEqual({});
    });

    it('ajustes, solicitud del socio y venta externa', () => {
        expect(extraSavingsSettingsPayload({ enabled: true, depositsPaused: 'yes', minDeposit: '20', lastDepositMonth: '11.7', targetExtraPercent: 25, targetAgasajoPercent: 50 }))
            .toEqual({ enabled: true, depositsPaused: false, minDeposit: 20, lastDepositMonth: 11, targetExtraPercent: 25, targetAgasajoPercent: 50 });
        expect(withdrawalRequestPayload({ amount: '280', reason: '' })).toEqual({ amount: 280 });
        expect(externalSalePayload({ amount: 40, buyerNote: 'Vecino', soldAt: '' })).toEqual({ amount: 40, buyerNote: 'Vecino' });
    });
});
