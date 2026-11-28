import { capitalTargetsFromConfig, largestRemainder, planCapitalFunding, usesCapitalBooks } from './capital-funding';

const total = (rows: { cents: number }[]) => rows.reduce((sum, row) => sum + row.cents, 0);
const of = (plan: ReturnType<typeof planCapitalFunding>, bucket: string, userId: string | null) =>
    plan.rows.find((row) => row.bucket === bucket && row.userId === userId)?.cents ?? 0;

// Ejemplo de referencia de docs/ahorro-extra.md §6.1: cuotas de $60 (Ana, Beto, Carla, Diego),
// agasajo de $60 (todos menos Diego), extra Ana $300 y Beto $50.
const example = () => ({
    fee: { Ana: 6000, Beto: 6000, Carla: 6000, Diego: 6000 },
    agasajo: { Ana: 6000, Beto: 6000, Carla: 6000 },
    extra: { Ana: 30000, Beto: 5000 },
});

describe('largestRemainder', () => {
    it('reparte en proporción y suma exacto el total', () => {
        expect(largestRemainder(1000, { a: 1, b: 1, c: 1 })).toEqual({ a: 334, b: 333, c: 333 });
        expect(largestRemainder(8750, { Ana: 30000, Beto: 5000 })).toEqual({ Ana: 7500, Beto: 1250 });
    });

    it('a igual resto, el centavo va por clave ascendente (determinista)', () => {
        expect(largestRemainder(13125, { Diego: 6000, Ana: 6000, Carla: 6000, Beto: 6000 }))
            .toEqual({ Ana: 3282, Beto: 3281, Carla: 3281, Diego: 3281 });
    });

    it('pesos en cero o negativos no reciben nada', () => {
        expect(largestRemainder(100, { a: 0, b: -5, c: 2 })).toEqual({ c: 100 });
        expect(largestRemainder(100, { a: 0 })).toEqual({});
    });
});

describe('planCapitalFunding', () => {
    it('préstamo de $350 del ejemplo: 25 % extra, 75 % grupo partido 50/50', () => {
        const plan = planCapitalFunding(35000, example());
        expect(plan.byBucket).toEqual({ extra: 8750, agasajo: 13125, fee: 13125, soma: 0 });
        expect(of(plan, 'extra', 'Ana')).toBe(7500);
        expect(of(plan, 'extra', 'Beto')).toBe(1250);
        for (const name of ['Ana', 'Beto', 'Carla']) expect(of(plan, 'agasajo', name)).toBe(4375);
        expect(of(plan, 'agasajo', 'Diego')).toBe(0);
        expect([of(plan, 'fee', 'Ana'), of(plan, 'fee', 'Beto'), of(plan, 'fee', 'Carla'), of(plan, 'fee', 'Diego')])
            .toEqual([3282, 3281, 3281, 3281]);
        expect(total(plan.rows)).toBe(35000);
    });

    it('sin ahorro extra, el grupo financia el 100 %', () => {
        const plan = planCapitalFunding(10000, { ...example(), extra: {} });
        expect(plan.byBucket).toEqual({ extra: 0, agasajo: 5000, fee: 5000, soma: 0 });
    });

    it('extra insuficiente: pone lo que tiene y el grupo completa', () => {
        const plan = planCapitalFunding(10000, { ...example(), extra: { Ana: 1000 } });
        expect(plan.byBucket).toEqual({ extra: 1000, agasajo: 4500, fee: 4500, soma: 0 });
    });

    it('agasajo agotado: la cuota completa la parte del grupo', () => {
        const free = { fee: { Ana: 10000, Beto: 10000 }, agasajo: { Ana: 1000 }, extra: {} };
        const plan = planCapitalFunding(10000, free);
        expect(plan.byBucket).toEqual({ extra: 0, agasajo: 1000, fee: 9000, soma: 0 });
    });

    it('cuota agotada: el agasajo completa con lo que le quede', () => {
        const free = { fee: { Ana: 2000 }, agasajo: { Ana: 9000 }, extra: {} };
        const plan = planCapitalFunding(10000, free);
        expect(plan.byBucket).toEqual({ extra: 0, agasajo: 8000, fee: 2000, soma: 0 });
    });

    it('si cuota y agasajo no alcanzan, el extra pone más que su meta', () => {
        const free = { fee: { Ana: 3000 }, agasajo: { Ana: 2000 }, extra: { Beto: 50000 } };
        const plan = planCapitalFunding(10000, free);
        expect(plan.byBucket).toEqual({ extra: 5000, agasajo: 2000, fee: 3000, soma: 0 });
    });

    it('lo que nadie puede poner lo pone el Fondo SOMA', () => {
        const free = { fee: { Ana: 3000 }, agasajo: {}, extra: { Beto: 1000 } };
        const plan = planCapitalFunding(10000, free);
        expect(plan.byBucket).toEqual({ extra: 1000, agasajo: 0, fee: 3000, soma: 6000 });
        expect(plan.rows).toContainEqual({ userId: null, bucket: 'soma', cents: 6000 });
        expect(total(plan.rows)).toBe(10000);
    });

    it('quien no pagó agasajo no financia con esa bolsa', () => {
        const plan = planCapitalFunding(35000, example());
        expect(plan.rows.some((row) => row.bucket === 'agasajo' && row.userId === 'Diego')).toBe(false);
    });

    it('un socio con retiro en espera no financia con su extra', () => {
        const plan = planCapitalFunding(35000, example(), undefined, ['Ana']);
        expect(of(plan, 'extra', 'Ana')).toBe(0);
        expect(of(plan, 'extra', 'Beto')).toBe(5000);
        expect(plan.byBucket.extra).toBe(5000);
        expect(total(plan.rows)).toBe(35000);
    });

    it('ignora saldos libres negativos', () => {
        const plan = planCapitalFunding(1000, { fee: { Ana: -500, Beto: 2000 }, agasajo: {}, extra: {} });
        expect(plan.rows).toEqual([{ userId: 'Beto', bucket: 'fee', cents: 1000 }]);
    });

    it('respeta metas configuradas', () => {
        const plan = planCapitalFunding(10000, example(), { extraPercent: 0, agasajoPercent: 20 });
        expect(plan.byBucket).toEqual({ extra: 0, agasajo: 2000, fee: 8000, soma: 0 });
    });

    it('monto inválido no produce filas', () => {
        expect(planCapitalFunding(0, example()).rows).toEqual([]);
        expect(planCapitalFunding(10.5, example()).rows).toEqual([]);
    });
});

describe('configuración', () => {
    it('lee las metas con valores por defecto', () => {
        expect(capitalTargetsFromConfig({})).toEqual({ extraPercent: 25, agasajoPercent: 50 });
        expect(capitalTargetsFromConfig({ extraSavings: { targetExtraPercent: 30, targetAgasajoPercent: 'x' } }))
            .toEqual({ extraPercent: 30, agasajoPercent: 50 });
    });

    it('las bolsas son una opción del grupo, no del año', () => {
        expect(usesCapitalBooks(true)).toBe(true);
        expect(usesCapitalBooks(false)).toBe(false);
        expect(usesCapitalBooks(null)).toBe(false);
        expect(usesCapitalBooks(undefined)).toBe(false);
    });
});
