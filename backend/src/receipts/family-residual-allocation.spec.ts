import { AllocationService } from '../charges/allocation.service';
import { buildFamilyResidualAllocation, resolveMultiUserAllocation } from './multi-user-allocation';

const now = new Date('2026-09-25T12:00:00Z');
const charge = (id: string, userId: string, amount: number, dueDate: string) => ({
    id, user_id: userId, type: 'fee', amount, paid_amount: 0, fine_amount: 0,
    due_date: dueDate, status: 'pending', loan_id: null,
});

function allocationWith(charges: ReturnType<typeof charge>[]) {
    const db = {
        query: jest.fn((sql: string, params: unknown[]) => {
            if (sql.includes('FROM savings_groups')) return Promise.resolve({ rows: [{ modules_config: {} }] });
            if (sql.includes('FROM charges')) {
                const owner = params[0];
                const owners = Array.isArray(owner) ? owner : [owner];
                return Promise.resolve({ rows: charges.filter((c) => owners.includes(c.user_id)) });
            }
            throw new Error(`Unexpected query: ${sql}`);
        }),
    };
    return new AllocationService(db as never);
}

describe('reparto del remanente familiar', () => {
    it('cubre $130 vigentes del líder y $70 de su dependiente, nunca $70 futuros del líder', async () => {
        const allocation = allocationWith([
            charge('alfredo-hoy', 'alfredo', 130, '2026-09-25'),
            charge('alfredo-futuro', 'alfredo', 70, '2026-10-25'),
            charge('familiar-hoy', 'familiar', 70, '2026-09-25'),
        ]);

        const result = await buildFamilyResidualAllocation(
            allocation, 'alfredo', ['familiar'], 'grupo', 200, now,
        );

        expect(result.strategy).toBe('exact_match');
        expect(result.allocations).toEqual([
            { chargeId: 'alfredo-hoy', userId: 'alfredo', amount: 130, fine: 0 },
            { chargeId: 'familiar-hoy', userId: 'familiar', amount: 70, fine: 0 },
        ]);
        expect(result.allocations.some((a) => a.chargeId === 'alfredo-futuro')).toBe(false);
    });

    it('no decide entre dos familiares que deben exactamente el mismo remanente', async () => {
        const allocation = allocationWith([
            charge('lider-hoy', 'lider', 130, '2026-09-25'),
            charge('hijo-1', 'hijo1', 70, '2026-09-25'),
            charge('hijo-2', 'hijo2', 70, '2026-09-25'),
        ]);
        const result = await buildFamilyResidualAllocation(
            allocation, 'lider', ['hijo1', 'hijo2'], 'grupo', 200, now,
        );
        expect(result.strategy).toBe('none');
        expect(result.allocations).toEqual([]);
    });

    it('no infiere familia si solo comparten teléfono sin vínculo formal', async () => {
        const allocation = allocationWith([
            charge('lider-hoy', 'lider', 130, '2026-09-25'),
            charge('otro-hoy', 'otro', 70, '2026-09-25'),
        ]);
        const own = await allocation.buildAllocation('lider', 'grupo', 200, now);
        const outcome = await resolveMultiUserAllocation(
            allocation, 'lider', 'grupo', 200, [{ userId: 'otro', firstName: 'Otro' }],
            '', [], own,
        );
        // La búsqueda general anterior puede proponer al otro; la vía automática
        // de remanente familiar no debe marcarlo como dependiente formal.
        expect(outcome.familyResidualDependentIds).toBeUndefined();
    });
});
