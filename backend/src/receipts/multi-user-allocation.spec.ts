import { resolveMultiUserAllocation } from './multi-user-allocation';

const ismael = { userId: 'ismael', firstName: 'Ismael' };
const kevin = { userId: 'kevin', firstName: 'Kevin' };

function makeAllocation(overrides: Partial<{
    explicitResult: any;
    typeResult: any;
    fallbackResult: any;
}> = {}) {
    return {
        buildAllocation: jest.fn().mockResolvedValue({ allocations: [], leftoverAmount: 41, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' }),
        buildAllocationFromExplicitAmounts: jest.fn().mockResolvedValue(
            overrides.explicitResult ?? { allocations: [], leftoverAmount: 0, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' },
        ),
        buildAllocationForCandidates: jest.fn().mockImplementation((userIds: string[], _groupId: string, _amount: number, _now?: Date, _client?: any, typeFilterByUser?: any) => {
            if (typeFilterByUser) return Promise.resolve(overrides.typeResult ?? { allocations: [], leftoverAmount: 0, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' });
            return Promise.resolve(overrides.fallbackResult ?? { allocations: [], leftoverAmount: 0, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' });
        }),
    } as any;
}

describe('resolveMultiUserAllocation', () => {
    it('capa 1: si los montos explícitos suman exacto el total y cada parte calza, gana el split explícito', async () => {
        const explicitResult = {
            allocations: [{ chargeId: 'c1', userId: 'carolina', amount: 20.5, fine: 0 }, { chargeId: 'c2', userId: 'ismael', amount: 20.5, fine: 0 }],
            leftoverAmount: 0, fullyCoveredChargeIds: ['c1', 'c2'], partiallyCoveredChargeId: null, strategy: 'exact_match',
        };
        const allocation = makeAllocation({ explicitResult });

        const outcome = await resolveMultiUserAllocation(allocation, 'carolina', 'group-1', 41, [ismael], '20.50 son míos, 20.50 de Ismael');

        expect(allocation.buildAllocationFromExplicitAmounts).toHaveBeenCalledWith(
            [{ userId: 'carolina', amount: 20.5 }, { userId: 'ismael', amount: 20.5 }], 'group-1', expect.any(Date));
        expect(outcome.allocationResult.strategy).toBe('exact_match');
        expect(outcome.candidateUserIds.sort()).toEqual(['carolina', 'ismael']);
        expect(allocation.buildAllocationForCandidates).not.toHaveBeenCalled();
    });

    it('capa 1 se ignora si los montos declarados NO suman el total del comprobante', async () => {
        const allocation = makeAllocation({ fallbackResult: { allocations: [], leftoverAmount: 41, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' } });

        await resolveMultiUserAllocation(allocation, 'carolina', 'group-1', 41, [ismael], '20.50 son míos'); // solo declara una parte, falta la de Ismael

        expect(allocation.buildAllocationFromExplicitAmounts).not.toHaveBeenCalled();
    });

    it('capa 1 se descarta si algún monto declarado no calza exacto -- no aplica "la mitad que sí dio"', async () => {
        const allocation = makeAllocation({
            explicitResult: { allocations: [], leftoverAmount: 41, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' },
            fallbackResult: { allocations: [{ chargeId: 'c1', userId: 'carolina', amount: 20.5, fine: 0 }], leftoverAmount: 0, fullyCoveredChargeIds: ['c1'], partiallyCoveredChargeId: null, strategy: 'exact_match' },
        });

        const outcome = await resolveMultiUserAllocation(allocation, 'carolina', 'group-1', 41, [ismael], '20.50 son míos, 20.50 de Ismael');

        expect(allocation.buildAllocationFromExplicitAmounts).toHaveBeenCalled();
        // Cae a la capa siguiente (fallback), nunca se queda con el resultado 'none' de la capa 1.
        expect(outcome.allocationResult.strategy).toBe('exact_match');
    });

    it('capa 2: si hay pista de tipo de cargo (sin monto), filtra por ese tipo antes de sumar a ciegas', async () => {
        const typeResult = {
            allocations: [{ chargeId: 'c1', userId: 'carolina', amount: 20, fine: 0 }, { chargeId: 'c2', userId: 'ismael', amount: 60, fine: 0 }],
            leftoverAmount: 0, fullyCoveredChargeIds: ['c1', 'c2'], partiallyCoveredChargeId: null, strategy: 'exact_match',
        };
        const allocation = makeAllocation({ typeResult });

        const outcome = await resolveMultiUserAllocation(allocation, 'carolina', 'group-1', 80, [ismael], 'el préstamo es de Ismael');

        // 'prestamo' se expande a los 3 tipos de cargo de préstamo (legado combinado +
        // capital/interés del modelo nuevo) -- ver CHARGE_TYPE_EXPANSION en payment-text-hints.ts.
        expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(
            ['carolina', 'ismael'], 'group-1', 80, expect.any(Date), undefined,
            { ismael: ['loan_payment', 'loan_capital', 'loan_interest'] },
        );
        expect(outcome.allocationResult.strategy).toBe('exact_match');
        expect(outcome.candidateUserIds).toEqual(['carolina', 'ismael']);
    });

    it('sin pistas ni vínculo familiar formal no infiere una combinación desde un teléfono compartido', async () => {
        const fallbackResult = { allocations: [], leftoverAmount: 0, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'exact_match' as const };
        const allocation = makeAllocation({ fallbackResult });

        const outcome = await resolveMultiUserAllocation(allocation, 'carolina', 'group-1', 41, [ismael, kevin], 'gracias');

        expect(allocation.buildAllocationForCandidates).not.toHaveBeenCalled();
        expect(outcome.candidateUserIds).toEqual(['carolina']);
        expect(outcome.allocationResult.strategy).toBe('none');
    });

    it('capa 3: si el texto menciona a un dependiente por nombre sin tipo/monto, restringe el fallback a ese/esos', async () => {
        const allocation = makeAllocation({ fallbackResult: { allocations: [], leftoverAmount: 0, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'exact_match' } });

        await resolveMultiUserAllocation(allocation, 'carolina', 'group-1', 41, [ismael, kevin], 'esto incluye la parte de Ismael también');

        expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(['carolina', 'ismael'], 'group-1', 41, expect.any(Date));
    });

    it('si ninguna capa calza exacto, devuelve el resultado de la última capa (strategy none) para que el llamador escale a admin', async () => {
        const allocation = makeAllocation();

        const outcome = await resolveMultiUserAllocation(allocation, 'carolina', 'group-1', 41, [ismael], 'gracias');

        expect(outcome.allocationResult.strategy).toBe('none');
    });
});
