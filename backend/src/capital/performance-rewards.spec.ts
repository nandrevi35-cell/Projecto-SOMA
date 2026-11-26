import { computeRewardPool, rankPerformers, RewardSplitError, splitRewardPool } from './performance-rewards';

// docs/ahorro-extra.md §2.9: interés del año $1.000, premio del 10 % → fondo de $100.
describe('computeRewardPool', () => {
    const earned = [
        { userId: 'Ana', bucket: 'fee' as const, cents: 30000 },
        { userId: 'Ana', bucket: 'extra' as const, cents: 8000 },
        { userId: 'Beto', bucket: 'agasajo' as const, cents: 25000 },
        { userId: 'Carla', bucket: 'fee' as const, cents: 36000 },
        { userId: null, bucket: 'soma' as const, cents: 1000 },
    ];

    it('cada bolsa aporta el mismo % de lo que ganó, extra y Fondo SOMA incluidos', () => {
        const pool = computeRewardPool(earned, 10);
        expect(pool.totalEarnedCents).toBe(100000);
        expect(pool.poolCents).toBe(10000);
        const of = (userId: string | null, bucket: string) =>
            pool.contributions.find((c) => c.userId === userId && c.bucket === bucket)!.contributionCents;
        expect(of('Ana', 'extra')).toBe(800); // quien ganó $80 aporta $8
        expect(of('Ana', 'fee')).toBe(3000);
        expect(of(null, 'soma')).toBe(100);
        expect(pool.contributions.reduce((s, c) => s + c.contributionCents, 0)).toBe(10000);
    });

    it('con centavos que no dividen exacto, los aportes suman el fondo y nadie aporta más de lo que ganó', () => {
        const pool = computeRewardPool([
            { userId: 'a', bucket: 'fee', cents: 333 },
            { userId: 'b', bucket: 'fee', cents: 333 },
            { userId: 'c', bucket: 'agasajo', cents: 334 },
        ], 7.5);
        expect(pool.poolCents).toBe(75);
        expect(pool.contributions.reduce((s, c) => s + c.contributionCents, 0)).toBe(75);
        for (const c of pool.contributions) expect(c.contributionCents).toBeLessThanOrEqual(c.cents);
    });

    it('0 % = sin premios', () => {
        expect(computeRewardPool(earned, 0).poolCents).toBe(0);
    });
});

describe('splitRewardPool', () => {
    const winners = [
        { userId: 'Diego', interestPaidCents: 30000, percent: 70, amountCents: 7000 },
        { userId: 'Carla', interestPaidCents: 15000, percent: 30, amountCents: 3000 },
    ];

    it('proporcional al interés que pagó cada premiado (300 : 150)', () => {
        expect(splitRewardPool(10000, winners, 'proportional')).toEqual({ Diego: 6667, Carla: 3333 });
    });

    it('en partes iguales', () => {
        expect(splitRewardPool(10000, winners, 'equal')).toEqual({ Diego: 5000, Carla: 5000 });
        expect(Object.values(splitRewardPool(10000, [...winners, { userId: 'Ana', interestPaidCents: 0 }], 'equal'))
            .reduce((a, b) => a + b, 0)).toBe(10000);
    });

    it('a mano por porcentaje (deben sumar 100 %)', () => {
        expect(splitRewardPool(10000, winners, 'manual_percent')).toEqual({ Diego: 7000, Carla: 3000 });
        expect(() => splitRewardPool(10000, [{ ...winners[0], percent: 60 }, winners[1]], 'manual_percent')).toThrow(RewardSplitError);
    });

    it('a mano por monto (deben sumar exacto el fondo)', () => {
        expect(splitRewardPool(10000, winners, 'manual_amount')).toEqual({ Diego: 7000, Carla: 3000 });
        expect(() => splitRewardPool(10000, [{ ...winners[0], amountCents: 7001 }, winners[1]], 'manual_amount')).toThrow(/sumar exacto/);
    });

    it('rechaza sin premiados, repetidos o proporcional sin interés', () => {
        expect(() => splitRewardPool(10000, [], 'equal')).toThrow(RewardSplitError);
        expect(() => splitRewardPool(10000, [winners[0], winners[0]], 'equal')).toThrow(/repetirse/);
        expect(() => splitRewardPool(10000, [{ userId: 'x', interestPaidCents: 0 }], 'proportional')).toThrow(/partes iguales/);
    });

    it('sin fondo no hay nada que repartir', () => {
        expect(splitRewardPool(0, winners, 'proportional')).toEqual({});
    });
});

describe('rankPerformers', () => {
    const base = { loanCount: 1, lentCents: 10000, lateInstallments: 0, finesPaidCents: 0, overdueAtClose: false, suspended: false };
    it('ordena por interés pagado y desempata por puntualidad; avisa sin excluir', () => {
        const ranking = rankPerformers([
            { ...base, userId: 'Carla', interestPaidCents: 15000 },
            { ...base, userId: 'Diego', interestPaidCents: 30000, overdueAtClose: true },
            { ...base, userId: 'Ana', interestPaidCents: 15000, lateInstallments: 2 },
            { ...base, userId: 'Beto', interestPaidCents: 5000, suspended: true },
        ]);
        expect(ranking.map((r) => r.userId)).toEqual(['Diego', 'Carla', 'Ana', 'Beto']);
        expect(ranking[0].warning).toBe('Cierra el año con deuda vencida');
        expect(ranking[3].warning).toBe('Está suspendido');
        expect(ranking[1]).toMatchObject({ rank: 2, warning: null });
    });
});
