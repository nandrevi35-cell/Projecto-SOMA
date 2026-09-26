import { resolveOwnTypeHint } from './single-user-intent';
import { AllocationService } from '../charges/allocation.service';

const exact = {
  strategy: 'exact_match',
  allocations: [{ chargeId: 'cuota-1', userId: 'user-1', amount: 20, fine: 0 }],
  leftoverAmount: 0,
  fullyCoveredChargeIds: ['cuota-1'],
  partiallyCoveredChargeId: null,
  ambiguousExactMatch: false,
};

describe('resolveOwnTypeHint', () => {
  it('acota un pago declarado como cuota y conserva el filtro para la relectura', async () => {
    const buildAllocationForCandidates = jest.fn().mockResolvedValue(exact);
    const allocation = {
      buildAllocationForCandidates,
    } as unknown as AllocationService;

    const result = await resolveOwnTypeHint(
      allocation,
      'user-1',
      'group-1',
      20,
      'Mi cuota de $20',
    );

    expect(result?.allocationResult).toBe(exact);
    expect(result?.typeFilterByUser).toEqual({ 'user-1': ['fee'] });
    expect(buildAllocationForCandidates).toHaveBeenCalledWith(
      ['user-1'],
      'group-1',
      20,
      expect.any(Date),
      undefined,
      { 'user-1': ['fee'] },
    );
  });

  it('no interpreta dos conceptos declarados como si fueran uno solo', async () => {
    const buildAllocationForCandidates = jest.fn();
    const allocation = {
      buildAllocationForCandidates,
    } as unknown as AllocationService;
    expect(
      await resolveOwnTypeHint(
        allocation,
        'user-1',
        'group-1',
        40,
        'Mi cuota de $20 y mi agasajo de $20',
      ),
    ).toBeNull();
    expect(buildAllocationForCandidates).not.toHaveBeenCalled();
  });

  it('no usa una declaración con importe distinto al comprobante', async () => {
    const allocation = {
      buildAllocationForCandidates: jest.fn(),
    } as unknown as AllocationService;
    expect(
      await resolveOwnTypeHint(
        allocation,
        'user-1',
        'group-1',
        30,
        'Mi cuota de $20',
      ),
    ).toBeNull();
  });

  it('no acepta un filtro que todavía deja dos combinaciones exactas', async () => {
    const allocation = {
      buildAllocationForCandidates: jest
        .fn()
        .mockResolvedValue({ ...exact, ambiguousExactMatch: true }),
    } as unknown as AllocationService;
    expect(
      await resolveOwnTypeHint(
        allocation,
        'user-1',
        'group-1',
        20,
        'Mi cuota de $20',
      ),
    ).toBeNull();
  });
});
