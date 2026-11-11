import { describe, expect, it } from 'vitest';
import {
    buildMemberLedgers, cycleNextStep, explainInterest, filterLedgers, interestFlow, nextMemberToPay,
    type CycleCloseout, type CycleMember, type DistributionMember, type DistributionScenario,
} from './annualCycle';

const dist = (over: Partial<DistributionMember>): DistributionMember => ({
    userId: 'u', fullName: 'Socio', status: 'active', feeContributions: 100, agasajoContributions: 10,
    feePercentage: 50, agasajoPercentage: 50, feeInterest: 8, agasajoInterest: 2, attributedInterest: 10,
    personalThreshold: 6.5, interestGenerated: 0, interestPending: 0, ownInterestConsidered: 0, ahorro: 110,
    reachesThreshold: false, bonus: 1, payout: 10, interestBeforeSuspension: 10, suspensionWithheld: 0,
    suspensionRedistribution: 0, ...over,
});

// Ana cumple (ahorró igual que Beto) y se queda con lo que Beto cede.
const ana = dist({ userId: 'a', fullName: 'Ana', ownInterestConsidered: 9, reachesThreshold: true, payout: 14, interestBeforeSuspension: 14 });
const beto = dist({ userId: 'b', fullName: 'Beto', ownInterestConsidered: 5, payout: 6, interestBeforeSuspension: 6 });
const scenario: DistributionScenario = {
    policy: { thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50 },
    totalInterest: 20, feeFund: 16, agasajoFund: 4, totalFeeContributions: 200, totalAgasajoContributions: 20,
    bonus: 1, calculationMode: 'standard', suspensionWithheld: 0, suspensionRedistributed: 0,
    suspensionUnallocated: 0, unallocatedInterest: 0, distribution: [ana, beto],
};

const member = (over: Partial<CycleMember>): CycleMember => ({
    userId: 'u', fullName: 'Socio', status: 'active', feeRefund: 100, interestRefund: 10, agasajoRefund: 0,
    agasajoEligible: 10, entitlement: 110, paid: 0, remaining: 110, overpaid: 0, outstandingDebt: 0,
    paymentStatus: 'pending', ...over,
});
const closeout = (over: Partial<CycleCloseout> = {}): CycleCloseout => ({
    status: 'draft', cashAvailable: 500,
    totals: { entitlement: 220, paid: 0, remaining: 220 },
    members: [member({ userId: 'a', fullName: 'Ana', interestRefund: 14 }), member({ userId: 'b', fullName: 'Beto', interestRefund: 6 })],
    payouts: [], ...over,
});

describe('interestFlow', () => {
    it('cuadra lo atribuido contra lo recibido por grupo y mide lo que se movió', () => {
        const flow = interestFlow(scenario);
        expect(flow.groups).toEqual([
            { key: 'cumplen', label: 'Cumplen el mínimo', count: 1, attributed: 10, payout: 14 },
            { key: 'no-cumplen', label: 'No cumplen', count: 1, attributed: 10, payout: 6 },
        ]);
        expect(flow.moved).toBe(4);
        expect(flow.groups.reduce((s, g) => s + g.payout, 0) + flow.unallocated).toBe(flow.fund);
    });
});

describe('explainInterest', () => {
    it('explica a quien cumple que conserva lo suyo y recibe el extra', () => {
        const story = explainInterest(ana, scenario);
        expect(story.outcome).toBe('cumple');
        expect(story.steps.map(s => s.title)).toEqual([
            'Lo que le toca por lo que ahorró',
            '¿Movió el dinero del grupo? (mínimo 65 %)',
            'Conserva lo suyo y recibe extra',
        ]);
        expect(story.steps[2].text).toContain('$4,00');
    });

    it('explica a quien no cumple cuánto cede', () => {
        const story = explainInterest(beto, scenario);
        expect(story.outcome).toBe('no-cumple');
        expect(story.steps[2].text).toContain('Los $4,00 restantes pasan');
    });

    it('añade la retención a un suspendido', () => {
        const story = explainInterest({ ...beto, status: 'suspended', suspensionWithheld: 3, payout: 3 }, scenario);
        expect(story.steps.at(-1)?.title).toBe('Retención por suspensión');
        expect(story.steps.at(-1)?.amount).toBe(3);
    });

    it('marca el reparto proporcional excepcional', () => {
        expect(explainInterest(ana, { ...scenario, calculationMode: 'proportional-fallback' }).outcome).toBe('proporcional');
    });
});

describe('buildMemberLedgers', () => {
    it('une cada saldo con su explicación y detecta si el interés aprobado se desfasó', () => {
        const frozen = closeout({ status: 'frozen', members: [member({ userId: 'a', fullName: 'Ana', interestRefund: 13 })] });
        const [row] = buildMemberLedgers(frozen, scenario);
        expect(row.outcome).toBe('cumple');
        expect(row.interestDrift).toBe(1);
        expect(buildMemberLedgers(frozen, null)[0].story).toBeNull();
    });

    it('filtra por estado y busca por nombre', () => {
        const rows = buildMemberLedgers(closeout({ members: [
            member({ userId: 'a', fullName: 'Ana', paymentStatus: 'paid', remaining: 0 }),
            member({ userId: 'b', fullName: 'Beto', outstandingDebt: 5 }),
        ] }), scenario);
        expect(filterLedgers(rows, 'pending', '').map(r => r.fullName)).toEqual(['Beto']);
        expect(filterLedgers(rows, 'delivered', '').map(r => r.fullName)).toEqual(['Ana']);
        expect(filterLedgers(rows, 'debt', '').map(r => r.fullName)).toEqual(['Beto']);
        expect(filterLedgers(rows, 'no-cumple', '').map(r => r.fullName)).toEqual(['Beto']);
        expect(filterLedgers(rows, 'all', 'an').map(r => r.fullName)).toEqual(['Ana']);
    });
});

describe('cycleNextStep', () => {
    const opts = { year: 2026, configChanged: false, freezeAllowed: false };
    it('antes de diciembre pide revisar', () => {
        expect(cycleNextStep(closeout(), opts)).toMatchObject({ stage: 'review', action: 'members' });
    });
    it('prioriza guardar el agasajo', () => {
        expect(cycleNextStep(closeout(), { ...opts, configChanged: true }).action).toBe('save-agasajo');
    });
    it('en diciembre invita a aprobar y avisa si falta caja', () => {
        const step = cycleNextStep(closeout({ cashAvailable: 100 }), { ...opts, freezeAllowed: true });
        expect(step).toMatchObject({ stage: 'approve', action: 'approve', tone: 'warning' });
        expect(step.detail).toContain('$120,00');
    });
    it('aprobado: cuenta a quién falta entregar', () => {
        expect(cycleNextStep(closeout({ status: 'frozen' }), opts)).toMatchObject({ stage: 'deliver', title: 'Faltan 2 socios por recibir su dinero' });
    });
    it('liquidado con avisos fallidos lleva al historial', () => {
        const done = closeout({
            status: 'frozen', totals: { entitlement: 220, paid: 220, remaining: 0 },
            members: [member({ remaining: 0, paymentStatus: 'paid' })],
            payouts: [{ reversedAt: null, notificationStatus: 'failed' }],
        });
        expect(cycleNextStep(done, opts).action).toBe('deliveries');
        expect(cycleNextStep({ ...done, payouts: [] }, opts)).toMatchObject({ stage: 'done', tone: 'done' });
    });
});

describe('nextMemberToPay', () => {
    it('elige el mayor saldo pendiente sin deuda', () => {
        const next = nextMemberToPay([
            member({ userId: 'x', remaining: 300, outstandingDebt: 10 }),
            member({ userId: 'y', remaining: 200 }),
            member({ userId: 'z', remaining: 0 }),
        ]);
        expect(next?.userId).toBe('y');
    });
});
