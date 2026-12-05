import { describe, expect, it } from 'vitest';
import { defaultSelection, groupTemplate, itemKey, memberChargeItemsPayload, selectionTotal, type TemplateItem } from './memberChargeTemplate';

const item = (type: string, period: string, amount: number, alreadyHas = false): TemplateItem =>
    ({ type, period, amount, dueDate: `${period}-16T04:59:59.999Z`, members: 3, alreadyHas });

const items = [
    item('agasajo', '2027-01', 20),
    item('fee', '2027-02', 20), item('fee', '2027-01', 20, true),
    item('adminFee', '2027-01', 0.5), item('adminFee', '2027-02', 0.5),
];

describe('cuotas del socio nuevo', () => {
    it('agrupa por concepto en el orden de la app', () => {
        expect(groupTemplate(items).map((r) => [r.label, r.items.map((i) => i.period)])).toEqual([
            ['Cuota mensual', ['2027-01', '2027-02']],
            ['Gestión', ['2027-01', '2027-02']],
            ['Agasajo', ['2027-01']],
        ]);
    });

    it('marca todo lo que no tiene y suma sin errores de centavos', () => {
        const selected = defaultSelection(items);
        expect(selected.has(itemKey(items[2]))).toBe(false);
        expect(selectionTotal(items, selected)).toBe(41);
        selected.delete(itemKey(items[0]));
        selected.delete(itemKey(items[3]));
        expect(selectionTotal(items, selected)).toBe(20.5);
    });

    it('el cuerpo solo lleva tipo y mes válidos', () => {
        expect(memberChargeItemsPayload([
            { type: 'fee', period: '2027-02', amount: 999, id: 'x' },
            { type: 'loan_capital', period: '2027-02' },
            { type: 'agasajo', period: '2027-13' },
        ])).toEqual([{ type: 'fee', period: '2027-02' }]);
        expect(memberChargeItemsPayload('nada')).toEqual([]);
    });
});
