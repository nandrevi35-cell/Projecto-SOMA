import { daysCovered, interestCents, isBusinessDay, projectInterest } from './personal-interest';
import { paymentOccurrences, projectPlanning } from './personal-planning';

const HOL = new Set(['2026-11-02', '2026-11-03', '2026-12-25', '2027-01-01']);
const interest = { annualRate: 0.046496, dayBasis: 360, fromDate: '2026-10-19', extraBaseCents: 0, holidays: HOL };

describe('projectPlanning (sin interés)', () => {
    it('el gasto planificado deja el saldo en negativo y avisa cuánto falta y desde cuándo', () => {
        const result = projectPlanning({
            today: '2026-10-29', startBalanceCents: 10000,
            flows: [
                { id: 'universidad', date: '2026-11-30', kind: 'expense', cents: 30000 },
                { id: 'sueldo', date: '2026-12-15', kind: 'income', cents: 50000 },
            ],
        });
        expect(result.events.map((e) => [e.id, e.appliedOn, e.balanceAfterCents])).toEqual([
            ['universidad', '2026-11-30', -20000],
            ['sueldo', '2026-12-15', 30000],
        ]);
        expect(result.firstShortfall).toEqual({ date: '2026-11-30', balanceCents: -20000 });
        expect(result.lowest).toEqual({ date: '2026-11-30', balanceCents: -20000 });
        expect(result.endBalanceCents).toBe(30000);
        expect(result.totalInterestCents).toBe(0);
        expect(result.until).toBe('2026-12-15');
    });

    it('el mismo día entra primero el ingreso: el sueldo del día del arriendo sí alcanza', () => {
        const result = projectPlanning({
            today: '2026-10-29', startBalanceCents: 0,
            flows: [
                { id: 'arriendo', date: '2026-11-05', kind: 'expense', cents: 15000 },
                { id: 'sueldo', date: '2026-11-05', kind: 'income', cents: 15000 },
            ],
        });
        expect(result.events.map((e) => e.id)).toEqual(['sueldo', 'arriendo']);
        expect(result.firstShortfall).toBeNull();
    });

    it('lo planificado con fecha pasada se aplica hoy y queda marcado como vencido', () => {
        const result = projectPlanning({ today: '2026-10-29', startBalanceCents: 5000, flows: [{ id: 'luz', date: '2026-10-20', kind: 'expense', cents: 2000 }] });
        expect(result.events[0]).toMatchObject({ appliedOn: '2026-10-29', plannedOn: '2026-10-20', overdue: true, balanceAfterCents: 3000 });
        expect(result.points[0]).toEqual({ date: '2026-10-29', balanceCents: 3000 });
    });

    it('proyecta hasta la fecha pedida, pero nunca antes de lo último planificado', () => {
        const flows = [{ id: 'a', date: '2026-12-01', kind: 'expense' as const, cents: 100 }];
        expect(projectPlanning({ today: '2026-10-29', startBalanceCents: 0, flows, until: '2026-11-15' }).until).toBe('2026-12-01');
        expect(projectPlanning({ today: '2026-10-29', startBalanceCents: 0, flows, until: '2027-03-31' }).until).toBe('2027-03-31');
    });

    it('un saldo inicial negativo ya es un faltante hoy', () => {
        expect(projectPlanning({ today: '2026-10-29', startBalanceCents: -500, flows: [] }).firstShortfall).toEqual({ date: '2026-10-29', balanceCents: -500 });
    });
});

describe('projectPlanning (con interés diario)', () => {
    it('sin nada planificado da EXACTAMENTE lo mismo que la proyección del interés', () => {
        const reference = projectInterest({ startBalanceCents: 476107, annualRate: 0.046496, dayBasis: 360, fromDate: '2026-10-19', months: 3, holidays: HOL });
        const result = projectPlanning({ today: '2026-10-19', startBalanceCents: 476107, flows: [], until: '2026-12-31', interest });
        expect(result.totalInterestCents).toBe(reference.totalInterestCents); // 4765
        expect(result.endBalanceCents).toBe(reference.endBalanceCents); // 480872
        expect(result.months.map((m) => [m.month, m.interestCents, m.endBalanceCents])).toEqual(
            reference.months.map((m) => [m.month, m.interestCents, m.endBalanceCents]),
        );
    });

    it('un gasto baja el interés de los días siguientes; el interés acumulado se informa en cada evento', () => {
        const flows = [{ id: 'auto', date: '2026-11-10', kind: 'expense' as const, cents: 300000 }];
        const without = projectPlanning({ today: '2026-10-19', startBalanceCents: 476107, flows: [], until: '2026-12-31', interest });
        const withExpense = projectPlanning({ today: '2026-10-19', startBalanceCents: 476107, flows, until: '2026-12-31', interest });
        expect(withExpense.totalInterestCents).toBeLessThan(without.totalInterestCents);

        // Hasta el gasto, el interés es el mismo que sin gasto: se calculó día a día con la regla real.
        let manual = 0;
        let balance = 476107;
        for (let day = '2026-10-19'; day < '2026-11-10'; day = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
            if (isBusinessDay(day, HOL)) { const earned = interestCents(balance, 0.046496, 360, daysCovered(day, HOL)); balance += earned; manual += earned; }
        }
        expect(withExpense.events[0].interestBeforeCents).toBe(manual);
        expect(withExpense.events[0].balanceAfterCents).toBe(476107 + manual - 300000);
        expect(withExpense.endBalanceCents).toBe(476107 - 300000 + withExpense.totalInterestCents);
    });

    it('el capital de grupos genera interés pero no forma parte del saldo planificado', () => {
        const result = projectPlanning({ today: '2026-10-19', startBalanceCents: 0, flows: [], until: '2026-10-30', interest: { ...interest, extraBaseCents: 200000 } });
        expect(result.totalInterestCents).toBeGreaterThan(0);
        expect(result.endBalanceCents).toBe(result.totalInterestCents);
    });

    it('con la base en negativo no genera interés', () => {
        const result = projectPlanning({ today: '2026-10-19', startBalanceCents: -10000, flows: [], until: '2026-11-30', interest });
        expect(result.totalInterestCents).toBe(0);
    });

    it('no devenga antes de la fecha de inicio del interés', () => {
        const result = projectPlanning({ today: '2026-10-19', startBalanceCents: 476107, flows: [], until: '2026-10-23', interest: { ...interest, fromDate: '2026-10-24' } });
        expect(result.totalInterestCents).toBe(0);
    });
});

describe('paymentOccurrences (pagos por realizar en la proyección)', () => {
    it('un pago único aparece una sola vez, aunque caiga después del horizonte', () => {
        expect(paymentOccurrences({ dueOn: '2027-03-01', frequency: 'one_time' }, '2026-10-29', '2026-12-31')).toEqual(['2027-03-01']);
    });

    it('un pago mensual se repite hasta el horizonte respetando el día 31', () => {
        expect(paymentOccurrences({ dueOn: '2026-10-31', frequency: 'monthly', dayOfMonth: 31 }, '2026-10-29', '2027-01-31'))
            .toEqual(['2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31']);
    });

    it('vencido: cuenta el actual (se debe hoy), salta los periodos ya pasados y sigue desde hoy', () => {
        expect(paymentOccurrences({ dueOn: '2026-08-05', frequency: 'monthly', dayOfMonth: 5 }, '2026-10-29', '2026-12-31'))
            .toEqual(['2026-08-05', '2026-11-05', '2026-12-05']);
    });

    it('el vencimiento que cae justo hoy también cuenta', () => {
        expect(paymentOccurrences({ dueOn: '2026-09-29', frequency: 'monthly', dayOfMonth: 29 }, '2026-10-29', '2026-11-15'))
            .toEqual(['2026-09-29', '2026-10-29']);
    });

    it('semanal', () => {
        expect(paymentOccurrences({ dueOn: '2026-10-30', frequency: 'weekly' }, '2026-10-29', '2026-11-20'))
            .toEqual(['2026-10-30', '2026-11-06', '2026-11-13', '2026-11-20']);
    });
});
