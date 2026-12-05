import { buildChargeTemplate } from './member-charges';

const row = (user: string, type: string, period: string, amount: number, due = `${period}-16T04:59:59.999Z`) =>
    ({ user_id: user, type, period, amount, due_date: due });

describe('cuotas para un socio que entra tarde', () => {
    it('copia lo que tiene la mayoría, por tipo y mes, ordenado', () => {
        const items = buildChargeTemplate([
            row('a', 'agasajo', '2027-01', 20, '2027-04-16T04:59:59.999Z'),
            row('a', 'fee', '2027-01', 20), row('b', 'fee', '2027-01', 20), row('c', 'fee', '2027-01', 15),
            row('a', 'adminFee', '2027-01', 0.5),
            row('a', 'fee', '2027-02', 20),
            row('a', 'loan_capital', '2027-02', 50),
        ]);
        expect(items.map((i) => [i.type, i.period, i.amount, i.members])).toEqual([
            ['fee', '2027-01', 20, 3],
            ['adminFee', '2027-01', 0.5, 1],
            ['agasajo', '2027-01', 20, 1],
            ['fee', '2027-02', 20, 1],
        ]);
        expect(items[2].dueDate).toBe('2027-04-16T04:59:59.999Z');
    });

    it('sin cargos de otros socios no hay nada que copiar', () => {
        expect(buildChargeTemplate([])).toEqual([]);
    });
});
