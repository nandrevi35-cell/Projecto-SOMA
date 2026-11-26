import { computeCapitalBooks, ContributionRow, freeByBucket, negativeBuckets, ventureReturns } from './capital-books';
import { planCapitalFunding } from './capital-funding';

// docs/ahorro-extra.md §6: préstamo de $350 y luego el chancho de $200.
const contributions: ContributionRow[] = [
    ...['Ana', 'Beto', 'Carla', 'Diego'].map((userId) => ({ userId, bucket: 'fee' as const, cents: 6000 })),
    ...['Ana', 'Beto', 'Carla'].map((userId) => ({ userId, bucket: 'agasajo' as const, cents: 6000 })),
    { userId: 'Ana', bucket: 'extra', cents: 30000 },
    { userId: 'Beto', bucket: 'extra', cents: 5000 },
];

const loanFunding = () => planCapitalFunding(35000, freeByBucket(computeCapitalBooks(contributions, []))).rows;

describe('ventureReturns', () => {
    it('una actividad recupera primero el capital y después gana', () => {
        expect(ventureReturns('activity', 20000, { totalCents: 30000 })).toEqual({ capitalCents: 20000, interestCents: 10000 });
        expect(ventureReturns('activity', 20000, { totalCents: 18000 })).toEqual({ capitalCents: 18000, interestCents: 0 });
    });

    it('un préstamo no devuelve más capital que lo prestado', () => {
        expect(ventureReturns('loan', 35000, { capitalCents: 36000, interestCents: 3500 })).toEqual({ capitalCents: 35000, interestCents: 3500 });
    });
});

describe('computeCapitalBooks', () => {
    it('tras el préstamo, el dinero libre baja en lo que cada uno financió', () => {
        const books = computeCapitalBooks(contributions, [
            { kind: 'loan', id: 'L1', principalCents: 35000, fundings: loanFunding(), capitalReturnedCents: 0, interestReturnedCents: 0 },
        ]);
        expect(books.members.Ana.extra).toMatchObject({ contributed: 30000, funded: 7500, free: 22500, lent: 7500, earned: 0 });
        expect(books.members.Ana.fee.free).toBe(2718);
        expect(books.members.Beto.fee.free).toBe(2719);
        expect(books.members.Carla.agasajo.free).toBe(1625);
        expect(books.members.Diego.agasajo).toMatchObject({ contributed: 0, free: 0 });
    });

    it('el chancho de §6.2: financiamiento, recuperación y ganancia', () => {
        const loan = { kind: 'loan' as const, id: 'L1', principalCents: 35000, fundings: loanFunding(), capitalReturnedCents: 0, interestReturnedCents: 0 };
        const afterLoan = computeCapitalBooks(contributions, [loan]);
        const pig = planCapitalFunding(20000, freeByBucket(afterLoan));
        expect(pig.byBucket).toEqual({ extra: 5000, agasajo: 4875, fee: 10125, soma: 0 });

        const { capitalCents, interestCents } = ventureReturns('activity', 20000, { totalCents: 30000 });
        const books = computeCapitalBooks(contributions, [
            loan,
            { kind: 'activity', id: 'A1', principalCents: 20000, fundings: pig.rows, capitalReturnedCents: capitalCents, interestReturnedCents: interestCents },
        ]);
        const activity = books.ventures.find((v) => v.id === 'A1')!;
        const earned = (bucket: string, userId: string) => activity.shares.find((s) => s.bucket === bucket && s.userId === userId)!.earned;
        expect(earned('extra', 'Ana')).toBe(2143);
        expect(earned('extra', 'Beto')).toBe(357);
        expect(['Ana', 'Beto', 'Carla'].map((u) => earned('agasajo', u))).toEqual([813, 813, 813]);
        expect(['Ana', 'Beto', 'Carla', 'Diego'].map((u) => earned('fee', u))).toEqual([1265, 1266, 1265, 1265]);
        expect(activity.shares.reduce((sum, s) => sum + s.earned, 0)).toBe(10000);
        expect(activity.shares.every((s) => s.capitalReturned === s.funded)).toBe(true);
        // La ganancia vuelve libre a la misma bolsa: Ana tenía 22500 libres de extra, invirtió
        // 4286, recuperó 4286 y ganó 2143.
        expect(books.members.Ana.extra.free).toBe(22500 + 2143);
    });

    it('si la actividad pierde, cada financiador pierde en proporción', () => {
        const books = computeCapitalBooks(contributions, [
            { kind: 'activity', id: 'A1', principalCents: 20000, fundings: [
                { userId: 'Ana', bucket: 'extra', cents: 15000 },
                { userId: 'Beto', bucket: 'fee', cents: 5000 },
            ], capitalReturnedCents: 18000, interestReturnedCents: 0 },
        ]);
        expect(books.members.Ana.extra).toMatchObject({ funded: 15000, capitalReturned: 13500, lent: 1500, free: 30000 - 1500 });
        expect(books.members.Beto.fee).toMatchObject({ funded: 5000, capitalReturned: 4500, lent: 500 });
    });

    it('el interés de un préstamo se reparte con los porcentajes congelados y suma exacto', () => {
        const books = computeCapitalBooks(contributions, [
            { kind: 'loan', id: 'L1', principalCents: 35000, fundings: loanFunding(), capitalReturnedCents: 35000, interestReturnedCents: 3500 },
        ]);
        const shares = books.ventures[0].shares;
        expect(shares.reduce((sum, s) => sum + s.earned, 0)).toBe(3500);
        expect(shares.find((s) => s.bucket === 'extra' && s.userId === 'Ana')!.earned).toBe(750);
        const byBucket = (bucket: string) => shares.filter((s) => s.bucket === bucket).reduce((sum, s) => sum + s.earned, 0);
        expect(byBucket('extra')).toBe(875);
        expect(byBucket('agasajo') + byBucket('fee')).toBe(2625);
        // Todo devuelto: cada bolsa vuelve a tener su aporte más lo ganado, nada prestado.
        expect(books.members.Diego.fee.lent).toBe(0);
        expect(books.members.Diego.fee.free).toBe(6000 + books.members.Diego.fee.earned);
    });

    it('lo que puso el Fondo SOMA no es de ningún socio', () => {
        const books = computeCapitalBooks([], [
            { kind: 'loan', id: 'L1', principalCents: 1000, fundings: [{ userId: null, bucket: 'soma', cents: 1000 }], capitalReturnedCents: 400, interestReturnedCents: 50 },
        ]);
        expect(books.members).toEqual({});
        expect(books.somaVentures).toEqual({ funded: 1000, capitalReturned: 400, earned: 50, lent: 600 });
    });

    it('detecta bolsas negativas (dinero borrado que ya estaba prestado)', () => {
        const books = computeCapitalBooks([{ userId: 'Ana', bucket: 'fee', cents: 1000 }], [
            { kind: 'loan', id: 'L1', principalCents: 3000, fundings: [{ userId: 'Ana', bucket: 'fee', cents: 3000 }], capitalReturnedCents: 0, interestReturnedCents: 0 },
        ]);
        expect(negativeBuckets(books)).toEqual([{ userId: 'Ana', bucket: 'fee', free: -2000 }]);
        expect(freeByBucket(books).fee).toEqual({});
    });
});
