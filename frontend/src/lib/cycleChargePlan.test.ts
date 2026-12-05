import { describe, expect, it } from 'vitest';
import {
    agasajoDeadline, cycleChargesPayload, cycleTerms, defaultPlan, describeMonths, summarizePlan, yearlyTotalFor,
    type PlanMember,
} from './cycleChargePlan';

const config = {
    fees: { enabled: true, amount: '20', paymentDayOfMonth: '12', skipDecember: true },
    adminFee: { enabled: true, amount: '0.5', paymentDayOfMonth: '12' },
    agasajo: { enabled: true, amount: '20', months: '4', paymentDayOfMonth: '12' },
};
const members: PlanMember[] = [
    { id: 'ana', name: 'Ana', isSoma: false, inactive: false },
    { id: 'soma', name: 'SOMA', isSoma: true, inactive: false },
    { id: 'dora', name: 'Dora', isSoma: false, inactive: true },
];

describe('cycleChargePlan', () => {
    const terms = cycleTerms(config);

    it('lee montos, días y el plazo del agasajo de la configuración', () => {
        expect(terms.fee).toEqual({ enabled: true, amount: 20, dueDay: 12, skipDecember: true });
        expect(terms.agasajo).toMatchObject({ amount: 20, dueDay: 12, dueMonth: 3 });
        expect(agasajoDeadline(terms)).toBe('12 de abril');
        // Sin día propio, el agasajo usa el de la cuota.
        expect(cycleTerms({ ...config, agasajo: { enabled: true, amount: 20, months: 4 } }).agasajo.dueDay).toBe(12);
    });

    it('por defecto: todo el año, sin cuota de diciembre, SOMA sin gestión y sin suspendidos', () => {
        const plan = defaultPlan(terms, members);
        expect(plan.feeMonths).toHaveLength(11);
        expect(plan.adminFeeMonths).toHaveLength(12);
        expect(plan.agasajo).toBe(true);
        expect(plan.members).toEqual({ ana: ['fee', 'adminFee', 'agasajo'], soma: ['fee', 'agasajo'] });
        expect(yearlyTotalFor(plan.members.ana, plan, terms)).toBe(246); // 11×20 + 12×0.50 + 20
    });

    it('quien ya tiene valores conserva sus conceptos: no se le vuelve a proponer lo que se le quitó', () => {
        const plan = defaultPlan(terms, members, 2027, [
            { user_id: 'ana', type: 'fee', period: '2027-01' },
            { user_id: 'ana', type: 'adminFee', period: '2027-01' },
            { user_id: 'ana', type: 'agasajo', period: '2026-01' }, // otro ciclo: no cuenta
        ]);
        expect(plan.members).toEqual({ ana: ['fee', 'adminFee'], soma: ['fee', 'agasajo'] });
    });

    it('separa lo nuevo de lo que ya existe y suma en centavos', () => {
        const plan = defaultPlan(terms, members);
        const summary = summarizePlan(plan, terms, 2027, [
            { user_id: 'ana', type: 'fee', period: '2027-01' },
            { user_id: 'ana', type: 'agasajo', period: '2027-01' },
        ]);
        expect(summary).toMatchObject({ already: 2, members: 2, byType: { fee: 21, adminFee: 12, agasajo: 1 } });
        expect(summary.fresh).toBe(34);
        expect(summary.total).toBe(246 + 240 - 40); // Ana sin enero ni agasajo + SOMA (11×20 + 20)
    });

    it('arma el cuerpo exacto, sin socios vacíos', () => {
        const plan = { feeMonths: [2, 0], adminFeeMonths: [], agasajo: false, members: { ana: ['fee' as const], beto: [] } };
        expect(cycleChargesPayload(plan, 2027)).toEqual({
            feeMonths: ['2027-01', '2027-03'], adminFeeMonths: [], agasajo: false,
            members: [{ userId: 'ana', types: ['fee'] }],
        });
    });

    it('describe los meses en palabras', () => {
        expect(describeMonths([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBe('de enero a noviembre');
        expect(describeMonths([0, 2, 4])).toBe('enero, marzo y mayo');
        expect(describeMonths([5])).toBe('junio');
        expect(describeMonths([])).toBe('ningún mes');
    });
});

describe('sanitizeCycleChargesBody', () => {
    it('deja solo los campos del DTO y descarta lo inválido', async () => {
        const { sanitizeCycleChargesBody } = await import('./cycleChargePlan');
        expect(sanitizeCycleChargesBody({
            feeMonths: ['2027-01', 'enero', 5], adminFeeMonths: 'x', agasajo: 'true', extra: 1,
            members: [{ userId: 'ana', types: ['fee', 'loan_capital'], name: 'Ana' }, { userId: '', types: ['fee'] }, { userId: 'beto', types: [] }],
        })).toEqual({ feeMonths: ['2027-01'], adminFeeMonths: [], agasajo: false, members: [{ userId: 'ana', types: ['fee'] }] });
    });
});
