import {
    averageTerm,
    computeSuggestions,
    loanOptions,
    nextOffer,
    paceFromLoans,
    parseOfferAnswer,
    roundPeriod,
    paceFromPreviousCycle,
    paceLoans,
    projectAttribution,
    projectCash,
    type SuggestionInput,
    type SuggestionMemberInput,
} from './loan-suggestions';
import { DEFAULT_ANNUAL_POLICY } from '../groups/annual-policy';
import { DEFAULT_CAPITAL_TARGETS } from '../capital/capital-funding';

const participant = (userId: string, interestGenerated = 0, interestPending = 0) => ({
    userId, fullName: userId, status: 'active', feeContributions: 300, agasajoContributions: 0, interestGenerated, interestPending, ahorro: 300,
});

const member = (userId: string, over: Partial<SuggestionMemberInput> = {}, gen = 0, pend = 0): SuggestionMemberInput => ({
    userId,
    fullName: `Apellido - ${userId}`,
    firstName: userId,
    status: 'active',
    overdue: false,
    failedMonths: 0,
    pendingRequest: false,
    hasActiveLoan: false,
    maxTerm: 2,
    lentThisCycleCents: 0,
    participant: participant(userId, gen, pend),
    ...over,
});

// Ana y Beto aportaron $300 de cuota cada uno. Beto tiene un préstamo de $200 a 2 meses al 5 %
// (interés $10 al mes), financiado mitad y mitad: pagó la primera cuota y le falta la segunda.
const baseInput = (over: Partial<SuggestionInput> = {}): SuggestionInput => ({
    monthIndex: 5,
    ratePercent: 5,
    maxAmountCents: 0,
    policy: { ...DEFAULT_ANNUAL_POLICY },
    rewardPercent: 0,
    contributions: [
        { userId: 'ana', bucket: 'fee', cents: 30000 },
        { userId: 'beto', bucket: 'fee', cents: 30000 },
    ],
    ventures: [{
        kind: 'loan', id: 'L1', principalCents: 20000,
        fundings: [{ userId: 'ana', bucket: 'fee', cents: 10000 }, { userId: 'beto', bucket: 'fee', cents: 10000 }],
        capitalReturnedCents: 10000, interestReturnedCents: 1000,
    }],
    pendingByLoan: { L1: { capitalCents: 10000, interestCents: 1000 } },
    targets: DEFAULT_CAPITAL_TARGETS,
    excludedFromExtra: [],
    pace: { amountCents: 0, termMonths: 1, lentThisMonthCents: 0, source: 'none' },
    lendableNowCents: 100000,
    members: [member('ana'), member('beto', {}, 10, 10)],
    ...over,
});

describe('loanOptions', () => {
    it('plazo largo y un mes, en múltiplos de $10, que cubren lo necesario', () => {
        const options = loanOptions(1595, 1450, 2, 5, 0);
        expect(options.map((o) => [o.amountCents, o.termMonths, o.interestCents])).toEqual([[16000, 2, 1600], [32000, 1, 1600]]);
        expect(options.every((o) => o.reachesGoal)).toBe(true);
        expect(options[0].monthlyCents).toBe(8000 + 800);
    });

    it('el máximo del grupo: ofrece el máximo en plazo largo y dice que solo acerca', () => {
        const options = loanOptions(1595, 1450, 2, 5, 10000);
        expect(options).toHaveLength(1);
        expect(options[0]).toMatchObject({ amountCents: 10000, termMonths: 2, interestCents: 1000, reachesGoal: false });
    });

    it('sin plazo, sin tasa o sin falta no hay opciones', () => {
        expect(loanOptions(1000, 1000, 0, 5, 0)).toEqual([]);
        expect(loanOptions(1000, 1000, 2, 0, 0)).toEqual([]);
        expect(loanOptions(0, 0, 2, 5, 0)).toEqual([]);
    });

    it('noviembre: solo queda un mes y sale una sola opción', () => {
        expect(loanOptions(500, 500, 1, 5, 0).map((o) => o.termMonths)).toEqual([1]);
    });

    it('nunca menos de $10', () => {
        expect(loanOptions(10, 10, 3, 5, 0)[0].amountCents).toBe(1000);
    });
});

describe('ritmo del grupo', () => {
    it('promedio de los últimos 3 meses completos y plazo ponderado por monto', () => {
        const loans = [
            { monthIndex: 0, amountCents: 90000, termMonths: 1 },
            { monthIndex: 2, amountCents: 30000, termMonths: 3 },
            { monthIndex: 3, amountCents: 30000, termMonths: 1 },
            { monthIndex: 4, amountCents: 30000, termMonths: 2 },
            { monthIndex: 5, amountCents: 99900, termMonths: 9 }, // mes actual: no cuenta
        ];
        expect(paceFromLoans(loans, 5)).toEqual({ amountCents: 30000, termMonths: 2 });
        expect(paceFromLoans(loans, 0)).toBeNull();
        expect(paceFromLoans(loans, 1)).toEqual({ amountCents: 90000, termMonths: 1 });
    });

    it('enero usa el ciclo anterior, escalado por socios', () => {
        expect(paceFromPreviousCycle([{ amountCents: 1100000, termMonths: 2 }], 20, 30)).toEqual({ amountCents: 150000, termMonths: 2 });
        expect(paceFromPreviousCycle([], 20, 30)).toBeNull();
        expect(averageTerm([])).toBe(1);
    });

    it('los préstamos esperados van hasta noviembre y su plazo no pasa de diciembre', () => {
        const loans = paceLoans(8, { amountCents: 10000, termMonths: 3, lentThisMonthCents: 4000, source: 'cycle' });
        expect(loans).toEqual([
            { monthIndex: 8, amountCents: 6000, termMonths: 3 },
            { monthIndex: 9, amountCents: 10000, termMonths: 2 },
            { monthIndex: 10, amountCents: 10000, termMonths: 1 },
        ]);
    });
});

describe('interés atribuido proyectado', () => {
    it('cuenta completo lo que falta cobrar de los préstamos vigentes, con sus porcentajes', () => {
        // $20 de interés del préstamo de Beto, mitad para cada uno.
        expect(projectAttribution(baseInput(), [])).toEqual({ ana: 1000, beto: 1000 });
    });

    it('suma los préstamos esperados al ritmo del grupo', () => {
        const withPace = projectAttribution(baseInput({ pace: { amountCents: 10000, termMonths: 1, lentThisMonthCents: 0, source: 'cycle' } }), []);
        // Junio a noviembre: 6 préstamos de $100 a 1 mes = $30 de interés más.
        expect(withPace.ana + withPace.beto).toBe(2000 + 3000);
    });

    it('lo sugerido reemplaza los préstamos esperados de este mes (no se cuentan dos veces)', () => {
        const pace = { amountCents: 10000, termMonths: 1, lentThisMonthCents: 0, source: 'cycle' as const };
        const a = projectAttribution(baseInput({ pace }), [{ amountCents: 10000, termMonths: 1 }]);
        const b = projectAttribution(baseInput({ pace }), []);
        expect(a.ana + a.beto).toBe(b.ana + b.beto);
    });
});

describe('computeSuggestions', () => {
    it('a quien no llega le sugiere un préstamo; quien ya llega no recibe nada', () => {
        const result = computeSuggestions(baseInput());
        const ana = result.members.find((m) => m.userId === 'ana')!;
        const beto = result.members.find((m) => m.userId === 'beto')!;
        expect(beto.reaches).toBe(true);
        expect(beto.options).toEqual([]);
        expect(ana.reaches).toBe(false);
        expect(ana.gapCents).toBe(ana.goalCents);
        expect(ana.goalCents).toBe(Math.ceil(ana.attributedCents * 0.65));
        expect(ana.suggested).toBe(true);
        expect(ana.options[0].termMonths).toBe(2);
        expect(ana.options[0].interestCents).toBeGreaterThanOrEqual(ana.gapCents);
        expect(result.suggestions.map((s) => s.userId)).toEqual(['ana']);
        expect(ana.payoutIfReach!).toBeGreaterThan(ana.payoutIfNot!);
    });

    it('la meta se mueve: con su préstamo, Ana también financia una parte y gana más', () => {
        const result = computeSuggestions(baseInput());
        const ana = result.members.find((m) => m.userId === 'ana')!;
        expect(ana.attributedCents).toBeGreaterThan(1000);
    });

    it('excluye por atraso, meses fallados, solicitud pendiente o sin plazo, pero muestra cuánto falta', () => {
        for (const [over, reason] of [
            [{ overdue: true }, 'overdue'],
            [{ failedMonths: 1 }, 'failed_months'],
            [{ pendingRequest: true }, 'pending_request'],
            [{ hasActiveLoan: true }, 'active_loan'],
            [{ maxTerm: 0 }, 'no_term'],
            [{ status: 'suspended' }, 'suspended'],
        ] as const) {
            const result = computeSuggestions(baseInput({ members: [member('ana', over), member('beto', {}, 10, 10)] }));
            const ana = result.members.find((m) => m.userId === 'ana')!;
            expect(ana.excluded).toBe(reason);
            expect(ana.gapCents).toBeGreaterThan(0);
            expect(ana.options).toEqual([]);
            expect(ana.suggested).toBe(false);
        }
    });

    it('en diciembre ya no hay préstamos', () => {
        const ana = computeSuggestions(baseInput({ monthIndex: 11 })).members.find((m) => m.userId === 'ana')!;
        expect(ana.excluded).toBe('closed');
    });

    it('nunca sugiere más de lo que el grupo puede prestar hoy', () => {
        const result = computeSuggestions(baseInput({ lendableNowCents: 500 }));
        const ana = result.members.find((m) => m.userId === 'ana')!;
        expect(ana.suggested).toBe(false);
        expect(ana.noCash).toBe(true);
        expect(result.suggestedTotalCents).toBe(0);
    });

    it('sin caja para todos: va primero quien más perdería', () => {
        const input = baseInput({
            contributions: [
                { userId: 'ana', bucket: 'fee', cents: 30000 },
                { userId: 'beto', bucket: 'fee', cents: 30000 },
                { userId: 'cora', bucket: 'fee', cents: 90000 },
            ],
            ventures: [{
                kind: 'loan', id: 'L1', principalCents: 20000,
                fundings: [{ userId: 'ana', bucket: 'fee', cents: 4000 }, { userId: 'beto', bucket: 'fee', cents: 4000 }, { userId: 'cora', bucket: 'fee', cents: 12000 }],
                capitalReturnedCents: 10000, interestReturnedCents: 1000,
            }],
            members: [member('ana'), member('beto', {}, 10, 10), member('cora')],
        });
        const all = computeSuggestions(input);
        const first = all.suggestions[0];
        expect(first.userId).toBe('cora');
        const tight = computeSuggestions({ ...input, lendableNowCents: first.option.amountCents });
        expect(tight.suggestions.map((s) => s.userId)).toEqual(['cora']);
        expect(tight.members.find((m) => m.userId === 'ana')!.noCash).toBe(true);
    });
});

describe('projectCash', () => {
    const base = {
        monthIndex: 5,
        nowCashCents: 10000,
        pastClosingsCents: [1, 2, 3, 4, 5, null, null, null, null, null, null, null],
        pendingByMonthCents: [0, 0, 0, 0, 0, 0, 5000, 0, 0, 0, 0, 0],
        overdueCents: 0,
        collectionRate: 1,
        extraPaceCents: 0,
        withdrawalsCents: 0,
        ratePercent: 5,
        pace: { amountCents: 0, termMonths: 1, lentThisMonthCents: 0, source: 'none' as const },
        suggestions: [] as Array<{ amountCents: number; termMonths: number }>,
    };

    it('meses pasados reales, hoy, y lo que falta cobrar en los siguientes', () => {
        const months = projectCash(base);
        expect(months[0]).toMatchObject({ kind: 'actual', baseCents: 1 });
        expect(months[5]).toMatchObject({ kind: 'today', baseCents: 10000, withSuggestionsCents: null });
        expect(months[6]).toMatchObject({ kind: 'projected', baseCents: 15000 });
        expect(months[11].baseCents).toBe(15000);
    });

    it('con sugerencias: sale el préstamo y vuelve con su interés', () => {
        const months = projectCash({ ...base, suggestions: [{ amountCents: 8000, termMonths: 2 }] });
        // Julio: −8000 + 4000 de capital + 400 de interés; agosto: +4400.
        expect(months[6].withSuggestionsCents).toBe(15000 - 8000 + 4400);
        expect(months[7].withSuggestionsCents).toBe(15000 + 800);
        expect(months[7].baseCents).toBe(15000);
    });

    it('la tasa de cobro reduce lo que se espera cobrar', () => {
        expect(projectCash({ ...base, collectionRate: 0.5 })[6].baseCents).toBe(12500);
    });
});

describe('propuestas de una en una', () => {
    it('la fila: primero quien más perdería, nunca dos veces en la ronda, y solo si cabe en la caja', () => {
        const input = baseInput({
            contributions: [
                { userId: 'ana', bucket: 'fee', cents: 30000 },
                { userId: 'beto', bucket: 'fee', cents: 30000 },
                { userId: 'cora', bucket: 'fee', cents: 90000 },
            ],
            ventures: [{
                kind: 'loan', id: 'L1', principalCents: 20000,
                fundings: [{ userId: 'ana', bucket: 'fee', cents: 4000 }, { userId: 'beto', bucket: 'fee', cents: 4000 }, { userId: 'cora', bucket: 'fee', cents: 12000 }],
                capitalReturnedCents: 10000, interestReturnedCents: 1000,
            }],
            members: [member('ana'), member('beto', {}, 10, 10), member('cora')],
        });
        const result = computeSuggestions(input);
        expect(result.members.find((m) => m.userId === 'beto')!.rank).toBeNull();
        expect(nextOffer(result, new Set())?.userId).toBe('cora');
        expect(nextOffer(result, new Set(['cora']))?.userId).toBe('ana');
        expect(nextOffer(result, new Set(['cora', 'ana']))).toBeNull();
        expect(nextOffer({ ...result, lendableNowCents: 0 }, new Set())).toBeNull();
    });

    it('lee 1, 2, NO o sí; lo demás no es una respuesta', () => {
        expect(parseOfferAnswer('1', 2)).toEqual({ kind: 'option', index: 0 });
        expect(parseOfferAnswer(' La 2 por favor ', 2)).toEqual({ kind: 'option', index: 1 });
        expect(parseOfferAnswer('Opción 2', 2)).toEqual({ kind: 'option', index: 1 });
        expect(parseOfferAnswer('dos', 2)).toEqual({ kind: 'option', index: 1 });
        expect(parseOfferAnswer('2', 1)).toBeNull();
        expect(parseOfferAnswer('No gracias', 2)).toEqual({ kind: 'decline' });
        expect(parseOfferAnswer('NO', 1)).toEqual({ kind: 'decline' });
        expect(parseOfferAnswer('Sí, me interesa', 2)).toEqual({ kind: 'yes' });
        expect(parseOfferAnswer('si', 1)).toEqual({ kind: 'option', index: 0 });
        expect(parseOfferAnswer('Buenas tardes, envío el comprobante de la cuota de junio', 2)).toBeNull();
        expect(parseOfferAnswer('nombre', 2)).toBeNull();
        expect(parseOfferAnswer('', 2)).toBeNull();
    });

    it('la ronda del mes empieza el día siguiente al día de pago, de enero a noviembre', () => {
        expect(roundPeriod('2027-01-12', 2027, 12)).toBeNull();
        expect(roundPeriod('2027-01-13', 2027, 12)).toBe('2027-01');
        expect(roundPeriod('2027-02-05', 2027, 12)).toBe('2027-01');
        expect(roundPeriod('2027-02-13', 2027, 12)).toBe('2027-02');
        expect(roundPeriod('2027-12-20', 2027, 12)).toBe('2027-11');
        expect(roundPeriod('2026-12-20', 2027, 12)).toBeNull();
        expect(roundPeriod('2028-01-20', 2027, 12)).toBeNull();
    });
});
