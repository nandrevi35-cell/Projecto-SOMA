import { AllocationService } from './allocation.service';

function makeDb(charges: any[], moduleConfig: any = {}) {
    const query = jest.fn((sql: string) => {
        if (sql.includes('FROM savings_groups')) {
            return Promise.resolve({ rows: [{ modules_config: moduleConfig }] });
        }
        if (sql.includes('FROM charges')) {
            return Promise.resolve({ rows: charges });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

const NOW = new Date('2026-07-06T12:00:00');

function charge(overrides: Partial<{ id: string; type: string; amount: number; paid_amount: number; due_date: string; status: string }> = {}) {
    return {
        id: 'charge-1',
        type: 'fees',
        amount: 20,
        paid_amount: 0,
        due_date: '2099-01-01', // futuro por defecto -- no vencido, sin multa
        status: 'pending',
        ...overrides,
    };
}

describe('AllocationService.buildAllocation', () => {
    it('cubre exacto un único cargo pendiente sin dejar resto', async () => {
        const db = makeDb([charge({ amount: 20 })]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.leftoverAmount).toBe(0);
        expect(result.fullyCoveredChargeIds).toEqual(['charge-1']);
        expect(result.partiallyCoveredChargeId).toBeNull();
    });

    it('deja un cargo como parcialmente cubierto cuando el monto no alcanza', async () => {
        const db = makeDb([charge({ id: 'charge-1', amount: 50 })]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.leftoverAmount).toBe(0);
        expect(result.fullyCoveredChargeIds).toEqual([]);
        expect(result.partiallyCoveredChargeId).toBe('charge-1');
    });

    it('aplica el monto a los cargos más antiguos primero, repartiendo entre varios', async () => {
        const db = makeDb([
            charge({ id: 'charge-old', amount: 15, due_date: '2026-01-01' }),
            charge({ id: 'charge-new', amount: 30, due_date: '2026-06-01' }),
        ]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 40, NOW);

        expect(result.allocations).toEqual([
            { chargeId: 'charge-old', amount: 15, fine: 0 },
            { chargeId: 'charge-new', amount: 25, fine: 0 },
        ]);
        expect(result.fullyCoveredChargeIds).toEqual(['charge-old']);
        expect(result.partiallyCoveredChargeId).toBe('charge-new');
        expect(result.leftoverAmount).toBe(0);
    });

    it('deja como sobrante lo que excede los cargos pendientes, sin inventar a qué aplicarlo', async () => {
        const db = makeDb([charge({ amount: 20 })]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 30, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.leftoverAmount).toBe(10);
        expect(result.fullyCoveredChargeIds).toEqual(['charge-1']);
    });

    it('calcula la multa en vivo solo cuando el pago deja el cargo saldado, usando modules_config del grupo', async () => {
        const db = makeDb(
            [charge({ amount: 20, due_date: '2026-06-01', type: 'fees' })], // vencido respecto a NOW (2026-07-06)
            { fees: { fineType: 'fixed', fineAmount: '5' } },
        );
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 5 }]);
    });

    it('no calcula multa si el pago solo cubre parcialmente el cargo, aunque esté vencido', async () => {
        const db = makeDb(
            [charge({ amount: 20, due_date: '2026-06-01', type: 'fees' })],
            { fees: { fineType: 'fixed', fineAmount: '5' } },
        );
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 10, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 10, fine: 0 }]);
        expect(result.partiallyCoveredChargeId).toBe('charge-1');
    });

    it('ignora un pago previo parcial ya registrado (paid_amount) al calcular lo pendiente', async () => {
        const db = makeDb([charge({ amount: 50, paid_amount: 30 })]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([{ chargeId: 'charge-1', amount: 20, fine: 0 }]);
        expect(result.fullyCoveredChargeIds).toEqual(['charge-1']);
        expect(result.leftoverAmount).toBe(0);
    });

    it('devuelve todo el monto como sobrante si el usuario no tiene cargos pendientes', async () => {
        const db = makeDb([]);
        const service = new AllocationService(db);

        const result = await service.buildAllocation('user-1', 'group-1', 20, NOW);

        expect(result.allocations).toEqual([]);
        expect(result.leftoverAmount).toBe(20);
    });
});
