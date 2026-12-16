import { describe, expect, it } from 'vitest';
import { cashDays, cashMonthBreakdown, cashMonthSeries, type CashEntry } from './cashStatement';

const e = (id: string, kind: CashEntry['kind'], day: string, amount: number, balanceAfter: number, month = day.slice(0, 7)): CashEntry =>
    ({ id, kind, month, day, at: `${day}T12:00:00.000`, amount, balanceAfter, title: id });

// Como llega del backend: del más antiguo al más reciente, con el saldo acumulado.
const entries = [
    e('cuota-ana', 'payment', '2026-11-03', 20, 2020),
    e('prestamo-luis', 'loan', '2026-11-03', -500, 1520),
    e('salida', 'movement_out', '2026-11-12', -150, 1370),
    e('cuota-eva', 'payment', '2026-12-01', 20.1, 1390.1),
    e('rifa', 'movement_in', '2026-12-02', 40, 1430.1),
    e('devolucion', 'movement_recovery', '2026-12-02', 60, 1490.1),
];
const november = { month: '2026-11', opening: 2000, closing: 1370, income: 20, outflow: 650 };

describe('estado de cuenta de la caja', () => {
    it('agrupa el mes por día, lo más reciente primero', () => {
        expect(cashDays(entries, '2026-12').map((d) => [d.day, d.rows.map((r) => r.id)])).toEqual([
            ['2026-12-02', ['devolucion', 'rifa']],
            ['2026-12-01', ['cuota-eva']],
        ]);
    });

    it('filtra por tipo y por texto', () => {
        expect(cashDays(entries, '2026-11', 'loans').flatMap((d) => d.rows.map((r) => r.id))).toEqual(['prestamo-luis']);
        expect(cashDays(entries, '2026-12', 'unofficial').flatMap((d) => d.rows.map((r) => r.id))).toEqual(['devolucion', 'rifa']);
        expect(cashDays(entries, '2026-11', 'all', 'ANA').flatMap((d) => d.rows.map((r) => r.id))).toEqual(['cuota-ana']);
    });

    it('la serie del mes arranca en el saldo inicial y deja un punto por día', () => {
        expect(cashMonthSeries(entries, november)).toEqual([
            { date: '2026-11-01', balance: 2000 },
            { date: '2026-11-03', balance: 1520 },
            { date: '2026-11-12', balance: 1370 },
        ]);
    });

    it('resume el mes por tipo en centavos', () => {
        expect(cashMonthBreakdown(entries, '2026-12')).toEqual({ members: 20.1, loans: 0, unofficialIn: 100, unofficialOut: 0, closeout: 0, adminFee: 0, somaFines: 0 });
        expect(cashMonthBreakdown(entries, '2026-11')).toMatchObject({ members: 20, loans: 500, unofficialOut: 150 });
    });

    it('separa la gestión entregada a la administración, neta de su reversión', () => {
        const withAdmin = [
            e('gestion-ene', 'admin_fee_payout', '2027-01-13', -14, 986, '2027-01'),
            e('gestion-ene-r', 'admin_fee_reversal', '2027-01-20', 14, 1000, '2027-01'),
            e('gestion-ene-2', 'admin_fee_payout', '2027-01-20', -13.5, 986.5, '2027-01'),
        ];
        expect(cashMonthBreakdown(withAdmin, '2027-01').adminFee).toBe(13.5);
        expect(cashDays(withAdmin, '2027-01', 'adminFee').flatMap((d) => d.rows)).toHaveLength(3);
        expect(cashDays(withAdmin, '2027-01', 'members')).toHaveLength(0);
    });

    it('las multas al Fondo SOMA salen de la caja y van con el filtro de Gestión', () => {
        const fines: CashEntry[] = [
            { id: 'v1', kind: 'payment', month: '2026-12', day: '2026-12-02', at: '2026-12-02T10:00:00.000', amount: 30, balanceAfter: 30, title: 'Pago' },
            { id: 'sf:2026-12-02', kind: 'soma_fines', month: '2026-12', day: '2026-12-02', at: '2026-12-02T10:00:00.000', amount: -4.5, balanceAfter: 25.5, title: 'Multas al Fondo SOMA' },
        ];
        expect(cashMonthBreakdown(fines, '2026-12').somaFines).toBe(4.5);
        expect(cashDays(fines, '2026-12', 'adminFee').flatMap((d) => d.rows.map((r) => r.id))).toEqual(['sf:2026-12-02']);
    });
});

describe('multa pegada a su pago', () => {
    const base = { month: '2026-12', balanceAfter: 0, title: 'x' };
    const entries: CashEntry[] = [
        { ...base, id: 'v:1', kind: 'payment', day: '2026-12-02', at: '2026-12-02T10:00:00', amount: 25, title: 'Pago de Pérez - Ana' },
        { ...base, id: 'sf:v:1', kind: 'soma_fines', day: '2026-12-02', at: '2026-12-02T10:00:00', amount: -3, title: 'Multa al Fondo SOMA', detail: 'Multa de Pérez - Ana', parentId: 'v:1' },
        { ...base, id: 'v:2', kind: 'payment', day: '2026-12-03', at: '2026-12-03T10:00:00', amount: 20, title: 'Pago de Ruiz - Luis' },
    ];

    it('la multa no es una fila aparte: va debajo de su pago', () => {
        const days = cashDays(entries, '2026-12');
        expect(days.flatMap((d) => d.rows.map((r) => [r.id, r.attached.map((a) => a.id)]))).toEqual([
            ['v:2', []],
            ['v:1', ['sf:v:1']],
        ]);
    });

    it('el filtro de Gestión y SOMA trae el pago con su multa', () => {
        expect(cashDays(entries, '2026-12', 'adminFee').flatMap((d) => d.rows.map((r) => r.id))).toEqual(['v:1']);
        expect(cashMonthBreakdown(entries, '2026-12').somaFines).toBe(3);
    });
});
