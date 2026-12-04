import { goalPlan, monthsUntil } from './personal-goals';

describe('metas de ahorro: cálculo puro', () => {
    it('cuenta los meses incluyendo el actual y el de la meta', () => {
        expect(monthsUntil('2026-12-03', '2027-03-15')).toBe(4);
        expect(monthsUntil('2026-12-03', '2026-12-31')).toBe(1);
        expect(monthsUntil('2026-12-03', '2026-11-30')).toBe(0);
    });

    it('reparte lo que falta entre los meses que quedan, redondeando hacia arriba al centavo', () => {
        const plan = goalPlan({ target: 600, saved: 100, targetOn: '2027-03-15', today: '2026-12-03' });
        expect(plan).toMatchObject({ saved: 100, remaining: 500, monthsLeft: 4, perMonth: 125, achieved: false, late: false });
        // 100 / 3 = 33,333… → 33,34 para que tres aportes lleguen a 100.
        expect(goalPlan({ target: 100, saved: 0, targetOn: '2027-02-01', today: '2026-12-10' }).perMonth).toBe(33.34);
    });

    it('trabaja en centavos: 0,1 + 0,2 apartados no dejan un resto fantasma', () => {
        const plan = goalPlan({ target: 0.3, saved: 0.1 + 0.2, targetOn: '2027-01-01', today: '2026-12-01' });
        expect(plan.remaining).toBe(0);
        expect(plan.achieved).toBe(true);
        expect(plan.perMonth).toBeNull();
    });

    it('sin fecha solo informa el avance', () => {
        expect(goalPlan({ target: 200, saved: 50, today: '2026-12-03' })).toMatchObject({ progress: 0.25, monthsLeft: null, perMonth: null, late: false });
    });

    it('si la fecha pasó sin cumplirse, marca atraso y pide lo que falta de una vez', () => {
        expect(goalPlan({ target: 300, saved: 120, targetOn: '2026-11-20', today: '2026-12-03' })).toMatchObject({ late: true, perMonth: 180, monthsLeft: 0 });
    });

    it('lo apartado de más no da avance mayor a 100 %', () => {
        expect(goalPlan({ target: 100, saved: 150, today: '2026-12-03' })).toMatchObject({ progress: 1, remaining: 0, achieved: true });
    });
});
