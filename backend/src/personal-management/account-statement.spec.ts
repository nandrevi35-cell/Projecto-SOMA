import { buildAccountStatement } from './account-statement';
import { orderCashEntries, type CashEntryInput } from '../charges/cash-statement';

const cash = (id: string, kind: CashEntryInput['kind'], day: string, amount: number, parentId: string | null = null): CashEntryInput =>
    ({ id, kind, month: day.slice(0, 7), day, at: `${day}T10:00:00.000`, amount, title: id, parentId });

describe('buildAccountStatement (estado de cuenta de la cuenta del banco)', () => {
    const groupEntries = orderCashEntries([
        cash('v:1', 'payment', '2026-03-05', 25),
        cash('sf:v:1', 'soma_fines', '2026-03-05', -3, 'v:1'),
        cash('l:1', 'loan', '2026-03-20', -100),
        cash('v:0', 'payment', '2026-02-10', 40),
    ]);

    it('suma lo personal y la caja del grupo; la multa al Fondo SOMA se ve pero no mueve el saldo', () => {
        const result = buildAccountStatement({
            openingBalance: 500,
            personal: [{ id: 'a', day: '2026-02-01', amount: -20 }, { id: 'b', day: '2026-03-06', amount: 15 }],
            groups: [{ id: 'g', name: 'Grupo 2026', entries: groupEntries }],
            month: '2026-03',
        });
        expect(result.month_start).toBe(520);
        // Más reciente primero; la multa queda DEBAJO de su pago.
        expect(result.rows.map((r) => [r.id, r.amount, r.balanceAfter])).toEqual([
            ['g:l:1', -100, 460],
            ['p:b', 15, 560],
            ['g:v:1', 25, 545],
            ['g:sf:v:1', -3, 545],
        ]);
        const fine = result.rows[3];
        expect(fine.source === 'group' && fine.transfer && fine.parentId).toBe('g:v:1');
        expect(result.month_end).toBe(460);
    });

    it('un mes sin movimientos arranca y cierra en el saldo que traía', () => {
        const result = buildAccountStatement({ openingBalance: 0, personal: [], groups: [{ id: 'g', name: 'G', entries: groupEntries }], month: '2026-04' });
        expect(result).toMatchObject({ month_start: -35, month_end: -35, rows: [] });
        const before = buildAccountStatement({ openingBalance: 10, personal: [], groups: [{ id: 'g', name: 'G', entries: groupEntries }], month: '2026-01' });
        expect(before).toMatchObject({ month_start: 10, month_end: 10, rows: [] });
    });

    it('arma la historia del saldo de toda la cuenta para la gráfica, aunque se mire otro mes', () => {
        const result = buildAccountStatement({
            openingBalance: 500,
            personal: [{ id: 'a', day: '2026-02-01', amount: -20 }, { id: 'b', day: '2026-03-06', amount: 15 }],
            groups: [{ id: 'g', name: 'G', entries: groupEntries }],
            month: '2026-02',
            historySince: '2026-02-05',
        });
        expect(result.month_end).toBe(520);
        expect(result.history).toEqual([
            { date: '2026-02-05', balance: 480 },
            { date: '2026-02-10', balance: 520 },
            { date: '2026-03-05', balance: 545 },
            { date: '2026-03-06', balance: 560 },
            { date: '2026-03-20', balance: 460 },
        ]);
    });
});
