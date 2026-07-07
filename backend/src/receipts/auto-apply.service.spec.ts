import { ConflictException } from '@nestjs/common';
import { AutoApplyService } from './auto-apply.service';

function makeClient(overrides: Partial<{ dailyCount: number }> = {}) {
    const query = jest.fn().mockImplementation((sql: string) => {
        if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('pg_advisory_xact_lock')) return Promise.resolve({ rows: [] });
        if (sql.includes('count(*)::int AS n FROM vouchers')) return Promise.resolve({ rows: [{ n: overrides.dailyCount ?? 0 }] });
        throw new Error(`Unexpected client query: ${sql}`);
    });
    return { query, release: jest.fn() };
}

function makeDb(overrides: Partial<{ configRows: any[]; client: ReturnType<typeof makeClient> }> = {}) {
    const client = overrides.client ?? makeClient();
    return {
        query: jest.fn().mockImplementation((sql: string) => {
            if (sql.includes('FROM auto_payment_config')) {
                return Promise.resolve({ rows: overrides.configRows ?? [{ enabled: true, daily_cap: 30 }] });
            }
            throw new Error(`Unexpected pool query: ${sql}`);
        }),
        getClient: jest.fn().mockResolvedValue(client),
    } as any;
}

function makeAllocation(strategy: 'exact_match' | 'sequential_fill' | 'none' = 'exact_match') {
    return {
        buildAllocation: jest.fn().mockResolvedValue({
            allocations: [{ chargeId: 'charge-1', amount: 20, fine: 0 }],
            leftoverAmount: 0,
            fullyCoveredChargeIds: ['charge-1'],
            partiallyCoveredChargeId: null,
            strategy,
        }),
    } as any;
}

function makeCharges(overrides: Partial<{ applyResult: any; applyError: Error }> = {}) {
    return {
        applyVoucherWithClient: overrides.applyError
            ? jest.fn().mockRejectedValue(overrides.applyError)
            : jest.fn().mockResolvedValue(overrides.applyResult ?? { voucherId: 'voucher-1', count: 1 }),
        notifyReceiptStatus: jest.fn().mockResolvedValue(undefined),
    } as any;
}

const TODAY = new Date().toISOString().split('T')[0];

function baseInput(overrides: any = {}) {
    return {
        intakeId: 'intake-1',
        userId: 'user-1',
        groupId: 'group-1',
        amount: 20,
        transactionId: '40000001',
        bankName: 'Banco Pichincha',
        receiptDate: TODAY,
        allocationResult: {
            allocations: [{ chargeId: 'charge-1', amount: 20, fine: 0 }],
            leftoverAmount: 0,
            fullyCoveredChargeIds: ['charge-1'],
            partiallyCoveredChargeId: null,
            strategy: 'exact_match',
        },
        ...overrides,
    };
}

describe('AutoApplyService.tryApply', () => {
    it('aplica el pago cuando se cumplen todos los criterios', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges);

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: true, voucherId: 'voucher-1' });
        expect(charges.applyVoucherWithClient).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ autoApplied: true, intakeId: 'intake-1', transactionId: '40000001' }),
        );
        expect(charges.notifyReceiptStatus).toHaveBeenCalledWith('intake-1', 'group-1', 20);
    });

    it('rechaza si la estrategia no es exact_match (nunca auto-aplica un reparto por antigüedad)', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges);

        const result = await service.tryApply(baseInput({
            allocationResult: { allocations: [], leftoverAmount: 0, fullyCoveredChargeIds: [], partiallyCoveredChargeId: 'charge-1', strategy: 'sequential_fill' },
        }));

        expect(result).toEqual({ applied: false, reason: 'strategy_not_exact_match' });
        expect(db.getClient).not.toHaveBeenCalled(); // ni siquiera abre transacción/lock
    });

    it('rechaza si no hay N° de comprobante', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges);

        const result = await service.tryApply(baseInput({ transactionId: undefined }));

        expect(result).toEqual({ applied: false, reason: 'missing_transaction_id' });
        expect(db.getClient).not.toHaveBeenCalled();
    });

    it('rechaza si la fecha del comprobante está lejos del período actual', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges);

        const result = await service.tryApply(baseInput({ receiptDate: '2020-01-15' }));

        expect(result).toEqual({ applied: false, reason: 'date_out_of_range' });
        expect(db.getClient).not.toHaveBeenCalled();
    });

    it('respeta el tope diario de auto-aplicaciones', async () => {
        const client = makeClient({ dailyCount: 30 });
        const db = makeDb({ configRows: [{ enabled: true, daily_cap: 30 }], client });
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges);

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: false, reason: 'daily_cap_reached' });
        expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    });

    it('no aplica nada si auto_payment_config.enabled es false para el grupo', async () => {
        const db = makeDb({ configRows: [{ enabled: false, daily_cap: 30 }] });
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges);

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: false, reason: 'auto_apply_disabled' });
        expect(db.getClient).not.toHaveBeenCalled();
    });

    it('trata un comprobante duplicado (ConflictException) como caso dudoso, no como error interno', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges({ applyError: new ConflictException('Este comprobante ya fue registrado') });
        const service = new AutoApplyService(db, allocation, charges);

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: false, reason: 'duplicate_receipt' });
    });

    it('vuelve a calcular la asignación DENTRO de la transacción (con el client, no con el pool) antes de aplicar', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges);

        await service.tryApply(baseInput());

        const clientPassed = allocation.buildAllocation.mock.calls[0][4];
        expect(clientPassed).toBeDefined();
        expect(clientPassed).not.toBe(db); // nunca el pool compartido, siempre el client de la transacción con el lock
    });

    it('si la relectura dentro del lock ya no da exact_match (otro comprobante se aplicó mientras tanto), no aplica', async () => {
        const db = makeDb();
        const allocation = makeAllocation('sequential_fill'); // lo que devuelve la relectura DENTRO del lock
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges);

        const result = await service.tryApply(baseInput()); // input.allocationResult (pre-lock) sigue diciendo exact_match

        expect(result).toEqual({ applied: false, reason: 'strategy_changed_on_recheck' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    });
});
