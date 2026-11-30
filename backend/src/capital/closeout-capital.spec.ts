import { computeCapitalBooks, ContributionRow, VentureInput } from './capital-books';
import { computeCapitalCloseout, FrozenVenture, lateRecovery } from './closeout-capital';

// Ana y Beto. L1 ($20) se pagó completo con $4 de interés; L2 ($10) devolvió $4 de capital y
// $0.50 de interés, y quedan $6 afuera (Ana desde su agasajo, Beto desde su cuota).
const contributions: ContributionRow[] = [
    { userId: 'Ana', bucket: 'fee', cents: 1000 },
    { userId: 'Ana', bucket: 'agasajo', cents: 500 },
    { userId: 'Ana', bucket: 'extra', cents: 2000 },
    { userId: 'Beto', bucket: 'fee', cents: 1000 },
];
const L1: VentureInput = {
    kind: 'loan', id: 'L1', principalCents: 2000, capitalReturnedCents: 2000, interestReturnedCents: 400,
    fundings: [
        { userId: 'Ana', bucket: 'fee', cents: 500 },
        { userId: 'Ana', bucket: 'extra', cents: 500 },
        { userId: 'Beto', bucket: 'fee', cents: 1000 },
    ],
};
const L2 = (capital: number, interest: number): VentureInput => ({
    kind: 'loan', id: 'L2', principalCents: 1000, capitalReturnedCents: capital, interestReturnedCents: interest,
    fundings: [
        { userId: 'Ana', bucket: 'agasajo', cents: 500 },
        { userId: 'Beto', bucket: 'fee', cents: 500 },
    ],
});
const books = computeCapitalBooks(contributions, [L1, L2(400, 50)]);

describe('computeCapitalCloseout', () => {
    it('cada bolsa aporta el mismo % de lo que ganó y los aportes suman exacto el fondo', () => {
        const close = computeCapitalCloseout(books, ['Ana', 'Beto'], 10);
        expect(close.totalEarned).toBe(450);
        expect(close.pool).toBe(45);
        expect(close.members.Ana.buckets.fee.rewardContribution).toBe(10);
        expect(close.members.Ana.buckets.extra.rewardContribution).toBe(10);
        expect(close.members.Ana.buckets.agasajo.rewardContribution).toBe(3);
        expect(close.members.Beto.buckets.fee.rewardContribution).toBe(22);
        expect(close.poolByBucket).toEqual({ fee: 32, agasajo: 3, extra: 10, soma: 0 });
    });

    it('sin cobertura, lo que no volvió lo pierde cada financiador en su bolsa', () => {
        const close = computeCapitalCloseout(books, ['Ana', 'Beto'], 10);
        expect(close.ventures).toEqual([expect.objectContaining({ key: 'loan:L2', pending: 600, coverable: 600, covered: 0, returned: 450 })]);
        expect(close.members.Ana).toMatchObject({ feeCapital: 1000, agasajoCapital: 200, extraRefund: 2090, feeInterest: 90, agasajoInterest: 22, rewardContribution: 23 });
        expect(close.members.Beto).toMatchObject({ feeCapital: 700, feeInterest: 203, extraRefund: 0 });
    });

    it('el Fondo SOMA cubre en proporción a lo que cada uno tenía afuera, sin pasarse', () => {
        const half = computeCapitalCloseout(books, ['Ana', 'Beto'], 10, { 'loan:L2': 300 });
        expect(half.totalCovered).toBe(300);
        expect(half.members.Ana.agasajoCapital).toBe(350);
        expect(half.members.Beto.feeCapital).toBe(850);
        const tooMuch = computeCapitalCloseout(books, ['Ana', 'Beto'], 10, { 'loan:L2': 99999 });
        expect(tooMuch.totalCovered).toBe(600);
        expect(tooMuch.members.Beto.feeCapital).toBe(1000);
    });

    it('sin premios ni pérdidas, el extra vuelve completo y el interés entra entero a las normas', () => {
        const paid = computeCapitalBooks(contributions, [L1, L2(1000, 100)]);
        const close = computeCapitalCloseout(paid, ['Ana', 'Beto'], 0);
        expect(close.pool).toBe(0);
        expect(close.ventures).toEqual([]);
        expect(close.members.Ana).toMatchObject({ extraRefund: 2100, agasajoCapital: 500, agasajoInterest: 50 });
    });

    it('un socio sin movimientos aparece en cero', () => {
        expect(computeCapitalCloseout(books, ['Ana', 'Beto', 'Carla'], 10).members.Carla).toMatchObject({ feeCapital: 0, extraRefund: 0, rewardContribution: 0 });
    });
});

describe('lateRecovery', () => {
    const frozenFrom = (covered: number): FrozenVenture[] => computeCapitalCloseout(books, ['Ana', 'Beto'], 10, { 'loan:L2': covered })
        .ventures.map(({ key, pending, covered: c, returned, shares }) => ({ key, pending, covered: c, returned, shares }));

    it('lo cobrado después del cierre va a los financiadores en la parte no cubierta', () => {
        // Después de aprobar, el deudor paga $2 de capital y $0.25 de interés: $2.25 más.
        expect(lateRecovery(frozenFrom(0), { 'loan:L2': 675 })).toEqual({ Ana: 113, Beto: 112 });
        expect(lateRecovery(frozenFrom(300), { 'loan:L2': 675 })).toEqual({ Ana: 57, Beto: 56 });
        expect(lateRecovery(frozenFrom(600), { 'loan:L2': 675 })).toEqual({});
    });

    it('sin cobros nuevos no hay nada que entregar', () => {
        expect(lateRecovery(frozenFrom(0), { 'loan:L2': 450 })).toEqual({});
        expect(lateRecovery(frozenFrom(0), {})).toEqual({});
    });
});

describe('pérdidas mayores que lo aportado (la ganancia se volvió a prestar)', () => {
    // Ana aporta $1 a su cuota; L1 la presta toda y vuelve con $0.20 de interés; L2 presta los
    // $1.20 (capital + ganancia) y no vuelve nada. Su cuota queda en cero, no en −$0.20.
    const lost = computeCapitalBooks(
        [{ userId: 'Ana', bucket: 'fee', cents: 100 }, { userId: 'Beto', bucket: 'fee', cents: 100 }],
        [
            { kind: 'loan', id: 'L1', principalCents: 100, capitalReturnedCents: 100, interestReturnedCents: 20, fundings: [{ userId: 'Ana', bucket: 'fee', cents: 100 }] },
            { kind: 'loan', id: 'L2', principalCents: 120, capitalReturnedCents: 0, interestReturnedCents: 0, fundings: [{ userId: 'Ana', bucket: 'fee', cents: 120 }] },
        ],
    );

    it('la falta se descuenta de lo que ganó la misma bolsa y nada queda negativo', () => {
        const close = computeCapitalCloseout(lost, ['Ana', 'Beto'], 0);
        expect(close.members.Ana).toMatchObject({ feeCapital: 0, feeInterest: 0, deficit: 0 });
        // Lo que se entrega a todos = lo libre de las bolsas (+ lo cubierto): el cierre cuadra.
        const delivered = Object.values(close.members).reduce((s, m) => s + m.feeCapital + m.feeInterest + m.agasajoCapital + m.agasajoInterest + m.extraRefund, 0);
        expect(delivered).toBe(close.totalFree);
    });

    it('si el Fondo SOMA cubre la pérdida, vuelve el capital y la ganancia', () => {
        const close = computeCapitalCloseout(lost, ['Ana', 'Beto'], 0, { 'loan:L2': 120 });
        expect(close.members.Ana).toMatchObject({ feeCapital: 100, feeInterest: 20 });
    });
});
