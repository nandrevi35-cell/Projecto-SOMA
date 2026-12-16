import { buildCashStatement, CashEntryInput, orderCashEntries } from './cash-statement';

const entry = (id: string, kind: CashEntryInput['kind'], day: string, amount: number, month = day.slice(0, 7)): CashEntryInput =>
    ({ id, kind, month, day, at: `${day}T12:00:00.000Z`, amount, title: id });

describe('estado de cuenta de la caja del grupo', () => {
    it('acumula el saldo en orden y en centavos, sin restos de punto flotante', () => {
        const result = buildCashStatement([
            entry('prestamo', 'loan', '2027-01-20', -100),
            entry('cuota-ana', 'payment', '2027-01-10', 20.1),
            entry('cuota-luis', 'payment', '2027-01-10', 0.2),
            entry('cuota-eva', 'payment', '2027-01-15', 99.7),
        ], 2027);
        expect(result.entries.map((e) => [e.id, e.balanceAfter])).toEqual([
            ['cuota-ana', 20.1], ['cuota-luis', 20.3], ['cuota-eva', 120], ['prestamo', 20],
        ]);
        expect(result.balance).toBe(20);
    });

    it('el mismo día, lo que entra va antes que lo que sale', () => {
        const result = buildCashStatement([
            { ...entry('salida', 'movement_out', '2027-02-01', -50), at: '2027-02-01T09:00:00.000Z' },
            { ...entry('cuota', 'payment', '2027-02-01', 50), at: '2027-02-01T09:00:00.000Z' },
        ], 2027);
        expect(result.entries.map((e) => e.id)).toEqual(['cuota', 'salida']);
    });

    it('cada mes empieza donde cerró el anterior, como el arrastre del Resumen', () => {
        const result = buildCashStatement([
            entry('cuota', 'payment', '2027-01-10', 300),
            entry('prestamo', 'loan', '2027-02-03', -200),
            entry('devolucion', 'movement_recovery', '2027-02-20', 25.5),
        ], 2027);
        expect(result.months[0]).toEqual({ month: '2027-01', opening: 0, closing: 300, income: 300, outflow: 0 });
        expect(result.months[1]).toEqual({ month: '2027-02', opening: 300, closing: 125.5, income: 25.5, outflow: 200 });
        expect(result.months[11]).toMatchObject({ month: '2027-12', opening: 125.5, closing: 125.5 });
    });

    it('una salida no oficial cuenta en el mes de su período aunque su fecha sea otra', () => {
        const result = buildCashStatement([
            entry('cuota', 'payment', '2027-03-05', 100),
            entry('salida', 'movement_out', '2027-04-02', -40, '2027-03'),
        ], 2027);
        expect(result.months[2].closing).toBe(60);
        expect(result.entries.map((e) => e.id)).toEqual(['cuota', 'salida']);
    });
});

describe('orderCashEntries (multa pegada a su pago)', () => {
    it('la multa va justo después de su pago, con su mismo día, y no suelta si el pago no está', () => {
        const base = { title: 't', amount: 0 } as const;
        const ordered = orderCashEntries([
            { ...base, id: 'sf:v:1', kind: 'soma_fines', month: '2027-03', day: '2027-03-09', at: '2027-03-09T23:00:00.000', parentId: 'v:1' },
            { ...base, id: 'v:2', kind: 'payment', month: '2027-03', day: '2027-03-06', at: '2027-03-06T10:00:00.000' },
            { ...base, id: 'v:1', kind: 'payment', month: '2027-03', day: '2027-03-05', at: '2027-03-05T10:00:00.000' },
            { ...base, id: 'sf:v:9', kind: 'soma_fines', month: '2027-03', day: '2027-03-07', at: '2027-03-07T10:00:00.000', parentId: 'v:9' },
        ]);
        expect(ordered.map((e) => [e.id, e.day])).toEqual([
            ['v:1', '2027-03-05'], ['sf:v:1', '2027-03-05'], ['v:2', '2027-03-06'], ['sf:v:9', '2027-03-07'],
        ]);
    });
});
