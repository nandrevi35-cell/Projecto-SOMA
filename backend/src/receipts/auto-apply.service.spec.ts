import { ConflictException } from '@nestjs/common';
import { AutoApplyService, matchesDestinationAccount } from './auto-apply.service';

function makeClient(overrides: Partial<{ memberRows: any[]; dailyCount: number; duplicateAlreadyAlerted: boolean; duplicateVoucherId: string; linkedUserIds: string[]; configRows: any[]; destinationAccount: string; destinationName: string }> = {}) {
    const query = jest.fn().mockImplementation((sql: string, params?: any[]) => {
        if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('pg_advisory_xact_lock')) return Promise.resolve({ rows: [] });
        if (sql.includes('FROM savings_groups')) return Promise.resolve({ rows: [{ modules_config: { receipts: { destinationAccount: overrides.destinationAccount ?? '1234560824', destinationName: overrides.destinationName } } }] });
        if (sql.includes('FROM auto_payment_config')) return Promise.resolve({ rows: overrides.configRows ?? [{ enabled: true, daily_cap: 30 }] });
        if (sql.includes('family_head_id, status')) return Promise.resolve({rows:overrides.memberRows??(params?.[1]||[]).map((user_id:string)=>({user_id,status:'active',family_head_id:user_id==='user-1'?null:'user-1'}))});
        if (sql.includes('FROM group_members')) return Promise.resolve({ rows: (overrides.linkedUserIds ?? []).map((user_id) => ({ user_id })) });
        if (sql.includes('FROM vouchers') && sql.includes('transaction_id')) return Promise.resolve({ rows: overrides.duplicateVoucherId ? [{ id: overrides.duplicateVoucherId }] : [] });
        if (sql.includes('count(*)::int AS n FROM vouchers')) return Promise.resolve({ rows: [{ n: overrides.dailyCount ?? 0 }] });
        // Dedup de la alerta de duplicado (insertAdminAlert corre dentro de una transacción con lock).
        if (sql.includes('SELECT 1') && sql.includes('notification_logs')) return Promise.resolve({ rows: overrides.duplicateAlreadyAlerted ? [{ x: 1 }] : [] });
        if (sql.includes('INSERT INTO notification_logs')) return Promise.resolve({ rows: [{ id: 'log-dup' }] });
        throw new Error(`Unexpected client query: ${sql}`);
    });
    return { query, release: jest.fn() };
}

function makeDb(overrides: Partial<{ configRows: any[]; client: ReturnType<typeof makeClient>; userFirstName: string; userLastName: string; destinationAccount: string; destinationName: string; pendingPhone: string; alreadyAlertedToday: boolean; duplicateVoucherId: string; similarTransactionIds: string[] }> = {}) {
    const client = overrides.client ?? makeClient();
    return {
        query: jest.fn().mockImplementation((sql: string) => {
            if (sql.includes('FROM savings_groups')) return Promise.resolve({ rows: [{ modules_config: { receipts: { destinationAccount: overrides.destinationAccount ?? '2208010824', destinationName: overrides.destinationName ?? 'Andrade Velez Nixon Josue' } } }] });
            if (sql.includes('SELECT phone FROM whatsapp_receipt_intakes')) return Promise.resolve({rows:overrides.pendingPhone?[{phone:overrides.pendingPhone}]:[]});
            if (sql.includes('FROM auto_payment_config')) {
                return Promise.resolve({ rows: overrides.configRows ?? [{ enabled: true, daily_cap: 30 }] });
            }
            if (sql.includes('FROM vouchers v') && sql.includes('voucher_allocations va') && sql.includes('v.amount = $2')) {
                // Pagos del mismo socio con el mismo monto y la misma fecha (ocrSafetyGate).
                return Promise.resolve({ rows: (overrides.similarTransactionIds ?? []).map((transaction_id) => ({ transaction_id })) });
            }
            if (sql.includes('FROM vouchers') && sql.includes('transaction_id')) {
                return Promise.resolve({ rows: overrides.duplicateVoucherId ? [{ id: overrides.duplicateVoucherId }] : [] });
            }
            if (sql.includes("message LIKE '%tope diario%'")) {
                return Promise.resolve({ rows: overrides.alreadyAlertedToday ? [{ x: 1 }] : [] });
            }
            if (sql.includes('FROM users WHERE id')) {
                return Promise.resolve({ rows: [{ first_name: overrides.userFirstName ?? 'Nixon', second_name: overrides.userLastName ?? 'Andrade' }] });
            }
            if (sql.includes('UPDATE whatsapp_receipt_intakes')) {
                // Auto-descarte del intake duplicado.
                return Promise.resolve({ rows: [], rowCount: 1 });
            }
            if (sql.includes('INSERT INTO notification_logs')) {
                return Promise.resolve({ rows: [{ id: 'log-1' }] });
            }
            if (sql.includes('UPDATE notification_logs')) {
                return Promise.resolve({ rows: [] });
            }
            throw new Error(`Unexpected pool query: ${sql}`);
        }),
        getClient: jest.fn().mockResolvedValue(client),
    } as any;
}

function makeGroups(adminPhones: string[] = []) {
    return { getGroupAdminPhones: jest.fn().mockResolvedValue(adminPhones) } as any;
}

function makeNotificationQueue() {
    return { enqueue: jest.fn() } as any;
}

const flushMicrotasks = () => new Promise((resolve) => setImmediate(resolve));

function makeAllocation(
    strategy: 'exact_match' | 'sequential_fill' | 'none' = 'exact_match',
    multiStrategy: 'exact_match' | 'none' = 'exact_match',
) {
    return {
        buildAllocation: jest.fn().mockResolvedValue({
            allocations: [{ chargeId: 'charge-1', amount: 20, fine: 0 }],
            leftoverAmount: 0,
            fullyCoveredChargeIds: ['charge-1'],
            partiallyCoveredChargeId: null,
            strategy,
        }),
        buildAllocationForCandidates: jest.fn().mockResolvedValue({
            allocations: [
                { chargeId: 'charge-1', userId: 'user-1', amount: 20.5, fine: 0 },
                { chargeId: 'charge-2', userId: 'user-2', amount: 20.5, fine: 0 },
            ],
            leftoverAmount: 0,
            fullyCoveredChargeIds: ['charge-1', 'charge-2'],
            partiallyCoveredChargeId: null,
            strategy: multiStrategy,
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
        destinationAccount: '****0824',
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
    it.each([
        ['sábado a lunes', '2026-10-10T19:17:23Z', '2026-10-12'],
        ['domingo a lunes', '2026-10-11T19:17:23Z', '2026-10-12'],
        ['feriado y fin de semana', '2026-10-09T19:17:23Z', '2026-10-12'],
        ['feriados consecutivos', '2026-12-24T19:17:23Z', '2026-12-28'],
        ['cambio de mes', '2026-10-31T19:17:23Z', '2026-11-02'],
        ['cambio de año', '2026-12-31T19:17:23Z', '2027-01-04'],
        ['límite de siete días', '2026-10-09T19:17:23Z', '2026-10-16'],
    ])('accepts a nearby bank settlement date (%s) while keeping allocation anchored to reception', async (_, receivedAt, receiptDate) => {
        const charges = makeCharges();
        const allocation = makeAllocation();
        const service = new AutoApplyService(makeDb(), allocation, charges, makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput({ receivedAt, receiptDate }))).toEqual({ applied: true, voucherId: 'voucher-1' });
        expect(allocation.buildAllocation).toHaveBeenCalledWith('user-1', 'group-1', 20, new Date(receivedAt), expect.anything());
        expect(charges.applyVoucherWithClient).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ receiptDate, paidAt: new Date(receivedAt).toISOString() }));
    });

    it('validates the receiver against group configuration rather than a privileged role or name alone', async () => {
        const service = new AutoApplyService(makeDb(), makeAllocation(), makeCharges(), makeGroups(), makeNotificationQueue());
        const receiver = { bankName: 'Banco Pichincha', destinationName: 'Andrade Velez Nixon Josue' };
        expect(await service.isVerifiedGroupDestination('group-1', { ...receiver, destinationAccount: '***0824' })).toBe(true);
        expect(await service.isVerifiedGroupDestination('group-1', { ...receiver, destinationAccount: '0824' })).toBe(true);
        expect(await service.isVerifiedGroupDestination('group-1', { ...receiver, destinationAccount: '2209691515' })).toBe(false);
        expect(await service.isVerifiedGroupDestination('group-1', { ...receiver, destinationAccount: undefined })).toBe(false);
    });

    it('queues review notices for the sender and administrators without registering an outgoing transfer', async () => {
        const charges = makeCharges();
        const queue = makeNotificationQueue();
        const db = makeDb({ pendingPhone: '593999999999' });
        const service = new AutoApplyService(db, makeAllocation(), charges, makeGroups(['593988888888']), queue);
        expect(await service.requestReview(baseInput(), 'reversed_direction')).toEqual({ applied: false, reason: 'reversed_direction' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
        expect(queue.enqueue).toHaveBeenCalledWith('593999999999', expect.stringContaining('transferencia enviada por el grupo'), expect.any(Function), expect.objectContaining({ logIds: ['log-1'] }));
        expect(queue.enqueue).toHaveBeenCalledWith('593988888888', expect.stringContaining('cuenta receptora del grupo'), expect.any(Function), expect.objectContaining({ logIds: ['log-dup'] }));
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT (receipt_key)'), expect.arrayContaining(['review:tx:user-1:40000001']));
        // Otra copia del mismo comprobante (otro intake, mismo N°) usa la misma clave: el
        // ON CONFLICT evita un segundo "Comprobante en revisión" al socio.
        await service.requestReview({ ...baseInput(), intakeId: 'intake-2' }, 'reversed_direction');
        const reviewKeys = ((db as { query: jest.Mock }).query.mock.calls as Array<[string, unknown[]]>)
            .filter(([sql]) => sql.includes("'pending_review'"))
            .map(([, params]) => params[4]);
        expect(reviewKeys).toEqual(['review:tx:user-1:40000001', 'review:tx:user-1:40000001']);
    });

    it('aplica el pago cuando se cumplen todos los criterios', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: true, voucherId: 'voucher-1' });
        expect(charges.applyVoucherWithClient).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ autoApplied: true, intakeId: 'intake-1', transactionId: '40000001' }),
        );
        expect(charges.notifyReceiptStatus).toHaveBeenCalledWith('intake-1', 'group-1', 'voucher-1');
    });

    /* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment -- baseInput() es any, como en el resto del archivo */
    // docs/ocr-banco-de-pruebas.md: una sola lectura de la imagen no basta.
    it('manda a revisión si las dos lecturas del monto no coinciden', async () => {
        const charges = makeCharges();
        const service = new AutoApplyService(makeDb(), makeAllocation(), charges, makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput({ amountConfirmed: false }))).toEqual({ applied: false, reason: 'amount_unconfirmed' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
        expect(await service.tryApply(baseInput({ amountConfirmed: true }))).toEqual({ applied: true, voucherId: 'voucher-1' });
    });

    it.each([
        ['un dígito cambiado (5↔8)', '40000081', 'possible_duplicate'],
        ['un dígito de menos', '4000001', 'possible_duplicate'],
        ['dos dígitos cambiados', '40000661', 'possible_duplicate'],
        ['un número distinto', '73617841', 'applied'],
    ])('N° de comprobante parecido a un pago del mismo socio, monto y fecha: %s', async (_, similar, expected) => {
        const charges = makeCharges();
        const service = new AutoApplyService(makeDb({ similarTransactionIds: [similar] }), makeAllocation(), charges, makeGroups(), makeNotificationQueue());
        const result = await service.tryApply(baseInput());
        if (expected === 'applied') expect(result).toEqual({ applied: true, voucherId: 'voucher-1' });
        else {
            expect(result).toEqual({ applied: false, reason: expected });
            expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
        }
    });

    /* eslint-enable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment */
    it.each([undefined, '9999999999', '10824'])('no aplica un comprobante con cuenta receptora no verificada: %s', async (destinationAccount) => {
        const client = makeClient({ destinationAccount: '2208010824' });
        const charges = makeCharges();
        const service = new AutoApplyService(makeDb({ client }), makeAllocation(), charges, makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput({ destinationAccount }))).toEqual({ applied: false, reason: 'destination_account_unverified' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    });

    it.each(['2208010824', '****10824'])('acepta el destino completo o explícitamente enmascarado: %s', async (destinationAccount) => {
        const client = makeClient({ destinationAccount: '2208010824' });
        const service = new AutoApplyService(makeDb({ client }), makeAllocation(), makeCharges(), makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput({ destinationAccount }))).toEqual({ applied: true, voucherId: 'voucher-1' });
    });

    it('respeta un apagado realizado mientras esperaba los bloqueos', async () => {
        const client = makeClient({ configRows: [{ enabled: false, daily_cap: 30 }] });
        const charges = makeCharges();
        const service = new AutoApplyService(makeDb({ client }), makeAllocation(), charges, makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput())).toEqual({ applied: false, reason: 'auto_apply_disabled' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
        expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('usa el límite actualizado bajo bloqueo antes de aplicar', async () => {
        const client = makeClient({ dailyCount: 1, configRows: [{ enabled: true, daily_cap: 1 }] });
        const charges = makeCharges();
        const service = new AutoApplyService(makeDb({ client }), makeAllocation(), charges, makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput())).toEqual({ applied: false, reason: 'daily_cap_reached' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
        const sqls = client.query.mock.calls.map(([sql]: [string]) => sql);
        expect(sqls.findIndex((sql: string) => sql.includes('FROM auto_payment_config')))
            .toBeLessThan(sqls.findIndex((sql: string) => sql.includes('count(*)::int AS n FROM vouchers')));
    });

    it('rechaza si la estrategia no es exact_match (nunca auto-aplica un reparto por antigüedad)', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput({
            allocationResult: { allocations: [], leftoverAmount: 0, fullyCoveredChargeIds: [], partiallyCoveredChargeId: 'charge-1', strategy: 'sequential_fill' },
        }));

        expect(result).toEqual({ applied: false, reason: 'strategy_not_exact_match' });
        expect(db.getClient).not.toHaveBeenCalled(); // ni siquiera abre transacción/lock
    });

    it('no aplica una suma exacta si existen dos destinos de cargos posibles', async () => {
        const db = makeDb();
        const charges = makeCharges();
        const service = new AutoApplyService(db, makeAllocation(), charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput({
            allocationResult: { ...baseInput().allocationResult, ambiguousExactMatch: true },
        }));

        expect(result).toEqual({ applied: false, reason: 'ambiguous_exact_match' });
        expect(db.getClient).not.toHaveBeenCalled();
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    });

    it('rechaza si no hay N° de comprobante', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput({ transactionId: undefined }));

        expect(result).toEqual({ applied: false, reason: 'missing_transaction_id' });
        expect(db.getClient).not.toHaveBeenCalled();
    });

    it('rechaza si la fecha del comprobante está lejos del período actual', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput({ receiptDate: '2020-01-15' }));

        expect(result).toEqual({ applied: false, reason: 'date_out_of_range' });
        expect(db.getClient).not.toHaveBeenCalled();
    });

    it('no auto-aplica cuando el parser no detectó fecha, sin inventar la fecha de hoy', async () => {
        const db = makeDb();
        const charges = makeCharges();
        const service = new AutoApplyService(db, makeAllocation(), charges, makeGroups(), makeNotificationQueue());
        const result = await service.tryApply(baseInput({ receiptDate: undefined }));
        expect(result).toEqual({ applied: false, reason: 'missing_receipt_date' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    });

    it('rechaza una fecha imposible aunque el mes parezca cercano', async () => {
        const service = new AutoApplyService(makeDb(), makeAllocation(), makeCharges(), makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput({ receiptDate: '2026-02-31' }))).toEqual({ applied: false, reason: 'date_out_of_range' });
    });

    it('respeta el tope diario de auto-aplicaciones', async () => {
        const client = makeClient({ dailyCount: 30 });
        const db = makeDb({ configRows: [{ enabled: true, daily_cap: 30 }], client });
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: false, reason: 'daily_cap_reached' });
        expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    });

    it('no manda una alerta nueva de tope diario si ya se avisó al administrador hoy para este grupo', async () => {
        const client = makeClient({ dailyCount: 30 });
        const db = makeDb({ configRows: [{ enabled: true, daily_cap: 30 }], client, alreadyAlertedToday: true });
        const allocation = makeAllocation();
        const charges = makeCharges();
        const notificationQueue = makeNotificationQueue();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(['0991234567']), notificationQueue);

        await service.tryApply(baseInput());
        await flushMicrotasks();

        expect(notificationQueue.enqueue).not.toHaveBeenCalled();
    });

    it('no aplica nada si auto_payment_config.enabled es false para el grupo', async () => {
        const db = makeDb({ configRows: [{ enabled: false, daily_cap: 30 }] });
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: false, reason: 'auto_apply_disabled' });
        expect(db.getClient).not.toHaveBeenCalled();
    });

    it('descarta un comprobante duplicado antes de buscar cargos y no alerta al administrador', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges({ applyError: new ConflictException('Este comprobante ya fue registrado') });
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: false, reason: 'duplicate_receipt' });
    });

    it('un comprobante duplicado se auto-descarta para que NO reaparezca como disponible en Deudas Pendientes', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges({ applyError: new ConflictException('Este comprobante ya fue registrado') });
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        await service.tryApply(baseInput());
        await flushMicrotasks();

        const dismissCall = db.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes') && sql.includes('dismissed_at'));
        expect(dismissCall).toBeDefined();
        expect(dismissCall[1]).toEqual([
            'intake-1',
            'Comprobante duplicado: el N° de transacción ya estaba registrado',
        ]); // marca ESTE intake como descartado con motivo auditable
    });

    it('descarta un reenvío conocido antes de abrir la asignación y no lo escala al administrador', async () => {
        const db = makeDb({ duplicateVoucherId: 'voucher-original' });
        const allocation = makeAllocation();
        const charges = makeCharges();
        const queue = makeNotificationQueue();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(['0991234567']), queue);

        await expect(service.tryApply(baseInput())).resolves.toEqual({ applied: false, reason: 'duplicate_receipt' });
        expect(db.getClient).not.toHaveBeenCalled();
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
        expect(queue.enqueue).not.toHaveBeenCalled();
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE whatsapp_receipt_intakes'), expect.arrayContaining(['intake-1', expect.stringContaining('voucher-original')]));
    });

    it('descarta dentro del lock un duplicado que llegó al mismo tiempo que otro envío', async () => {
        const client = makeClient({ duplicateVoucherId: 'voucher-original' });
        const db = makeDb({ client });
        const allocation = makeAllocation();
        const charges = makeCharges();
        const queue = makeNotificationQueue();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(['0991234567']), queue);

        await expect(service.tryApply(baseInput())).resolves.toEqual({ applied: false, reason: 'duplicate_receipt' });
        expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        expect(allocation.buildAllocation).not.toHaveBeenCalled();
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('el dedup de alertas aplica a CUALQUIER motivo, no solo a duplicados (ej. comprobante sin N° reenviado)', async () => {
        // missing_transaction_id rechaza antes de abrir la transacción, pero la escalación
        // usa el mismo insertAdminAlert con dedup -- un reenvío del mismo comprobante ilegible
        // no debe volver a alertar.
        const client = makeClient({ duplicateAlreadyAlerted: true });
        const db = makeDb({ client });
        const queue = makeNotificationQueue();
        const service = new AutoApplyService(db, makeAllocation(), makeCharges(), makeGroups(['0991234567']), queue);

        const result = await service.tryApply(baseInput({ transactionId: undefined }));
        await flushMicrotasks();

        expect(result).toEqual({ applied: false, reason: 'missing_transaction_id' });
        expect(queue.enqueue).not.toHaveBeenCalled(); // ya se había alertado este mismo mensaje hoy
    });

    it('vuelve a calcular la asignación DENTRO de la transacción (con el client, no con el pool) antes de aplicar', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        await service.tryApply(baseInput());

        const clientPassed = allocation.buildAllocation.mock.calls[0][4];
        expect(clientPassed).toBeDefined();
        expect(clientPassed).not.toBe(db); // nunca el pool compartido, siempre el client de la transacción con el lock
    });

    it('si la relectura dentro del lock ya no da una combinación inequívoca (otro comprobante se aplicó mientras tanto), no aplica', async () => {
        const db = makeDb();
        const allocation = makeAllocation('sequential_fill'); // lo que devuelve la relectura DENTRO del lock
        // Sequential_fill CON sobrante/cargo parcial -- a diferencia del "limpio" (leftover
        // 0, nada en partial) que ahora sí se acepta, este sigue siendo genuinamente
        // ambiguo: otro comprobante ya se aplicó mientras tanto y corrió los cargos.
        allocation.buildAllocation.mockResolvedValue({
            allocations: [{ chargeId: 'charge-1', amount: 15, fine: 0 }],
            leftoverAmount: 5,
            fullyCoveredChargeIds: [],
            partiallyCoveredChargeId: 'charge-1',
            strategy: 'sequential_fill',
        });
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput()); // input.allocationResult (pre-lock) sigue diciendo exact_match

        expect(result).toEqual({ applied: false, reason: 'strategy_changed_on_recheck' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    });

    it('no sustituye silenciosamente los cargos elegidos si la relectura da otra suma exacta', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        allocation.buildAllocation.mockResolvedValue({
            ...baseInput().allocationResult,
            allocations: [{ chargeId: 'charge-2', amount: 20, fine: 0 }],
        });
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        expect(await service.tryApply(baseInput())).toEqual({ applied: false, reason: 'strategy_changed_on_recheck' });
        expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    });

    it('revalida bajo lock el mismo filtro de concepto confirmado por el socio', async () => {
        const db = makeDb();
        const allocation = makeAllocation();
        allocation.buildAllocationForCandidates.mockResolvedValue({
            ...baseInput().allocationResult,
            allocations: [{ chargeId: 'charge-1', userId: 'user-1', amount: 20, fine: 0 }],
        });
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        expect(await service.tryApply(baseInput({
            typeFilterByUser: { 'user-1': ['fee'] },
        }))).toEqual({ applied: true, voucherId: 'voucher-1' });
        expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(
            ['user-1'], 'group-1', 20, expect.any(Date), expect.anything(), { 'user-1': ['fee'] },
        );
        expect(allocation.buildAllocation).not.toHaveBeenCalled();
    });

    it('si la relectura dentro del lock da un sequential_fill LIMPIO (leftover 0, sin cargo parcial), aplica igual que un exact_match', async () => {
        const db = makeDb();
        const allocation = makeAllocation('sequential_fill'); // makeAllocation ya deja leftover 0 y partiallyCoveredChargeId null por default
        const charges = makeCharges();
        const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

        const result = await service.tryApply(baseInput());

        expect(result).toEqual({ applied: true, voucherId: 'voucher-1' });
        expect(charges.applyVoucherWithClient).toHaveBeenCalled();
    });

    describe('comprobante que cubre a un dependiente además del remitente', () => {
        it('revalida vínculo formal y desglose líder/familia bajo lock antes de aplicar', async () => {
            const client = makeClient({ linkedUserIds: ['user-2'] });
            const db = makeDb({ client });
            const allocation = makeAllocation();
            allocation.buildAllocation.mockResolvedValue({
                allocations: [{ chargeId: 'charge-1', amount: 130, fine: 0 }],
                leftoverAmount: 70, fullyCoveredChargeIds: ['charge-1'],
                partiallyCoveredChargeId: null, strategy: 'sequential_fill',
            });
            allocation.buildAllocationForCandidates.mockResolvedValue({
                allocations: [{ chargeId: 'charge-2', userId: 'user-2', amount: 70, fine: 0 }],
                leftoverAmount: 0, fullyCoveredChargeIds: ['charge-2'],
                partiallyCoveredChargeId: null, strategy: 'exact_match',
            });
            const charges = makeCharges();
            const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());
            const proposal = {
                allocations: [
                    { chargeId: 'charge-1', userId: 'user-1', amount: 130, fine: 0 },
                    { chargeId: 'charge-2', userId: 'user-2', amount: 70, fine: 0 },
                ],
                leftoverAmount: 0, fullyCoveredChargeIds: ['charge-1', 'charge-2'],
                partiallyCoveredChargeId: null, strategy: 'exact_match',
            };

            expect(await service.tryApply(baseInput({
                amount: 200, candidateUserIds: ['user-1', 'user-2'],
                familyResidualDependentIds: ['user-2'], allocationResult: proposal,
            }))).toEqual({ applied: true, voucherId: 'voucher-1' });
            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(
                ['user-2'], 'group-1', 70, expect.any(Date), client,
            );
            expect(charges.applyVoucherWithClient).toHaveBeenCalledWith(client, expect.objectContaining({
                charges: [{ id: 'charge-1', amount: 130, fine: 0 }, { id: 'charge-2', amount: 70, fine: 0 }],
            }));
        });

        it('rechaza la propuesta si el dependiente dejó de estar formalmente vinculado', async () => {
            const client = makeClient({ linkedUserIds: [] });
            const db = makeDb({ client });
            const allocation = makeAllocation();
            const charges = makeCharges();
            const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

            const result = await service.tryApply(baseInput({
                candidateUserIds: ['user-1', 'user-2'], familyResidualDependentIds: ['user-2'],
            }));

            expect(result).toEqual({ applied: false, reason: 'strategy_changed_on_recheck' });
            expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
            expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        });

        it('toma el lock de cada candidato y releé con buildAllocationForCandidates dentro de la transacción', async () => {
            const db = makeDb();
            const allocation = makeAllocation();
            const charges = makeCharges();
            const client = makeClient();
            db.getClient = jest.fn().mockResolvedValue(client);
            const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

            const result = await service.tryApply(baseInput({
                candidateUserIds: ['user-1', 'user-2'], amount: 41,
                allocationResult: {
                    allocations: [
                        { chargeId: 'charge-1', userId: 'user-1', amount: 20.5, fine: 0 },
                        { chargeId: 'charge-2', userId: 'user-2', amount: 20.5, fine: 0 },
                    ],
                    leftoverAmount: 0, fullyCoveredChargeIds: ['charge-1', 'charge-2'],
                    partiallyCoveredChargeId: null, strategy: 'exact_match',
                },
            }));

            expect(result).toEqual({ applied: true, voucherId: 'voucher-1' });
            expect(allocation.buildAllocationForCandidates).toHaveBeenCalledWith(
                ['user-1', 'user-2'], 'group-1', 41, expect.any(Date), client, undefined,
            );
            expect(allocation.buildAllocation).not.toHaveBeenCalled(); // el recheck usa la variante multi-usuario, no la de un solo usuario
            const lockCalls = client.query.mock.calls.filter(([sql]: [string]) => sql.includes('pg_advisory_xact_lock'));
            expect(lockCalls).toHaveLength(3);
            expect(lockCalls[0][1]).toEqual(['user-1']);
            expect(lockCalls[1][1]).toEqual(['user-2']);
            expect(lockCalls[2][1]).toEqual(['receipt-auto-cap:group-1']);

            const applyCall = charges.applyVoucherWithClient.mock.calls[0][1];
            expect(applyCall.charges).toEqual([
                { id: 'charge-1', amount: 20.5, fine: 0 },
                { id: 'charge-2', amount: 20.5, fine: 0 },
            ]);
        });

        it('sin dependientes (candidateUserIds no seteado), se comporta exactamente igual que antes (single-user)', async () => {
            const db = makeDb();
            const allocation = makeAllocation();
            const charges = makeCharges();
            const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

            await service.tryApply(baseInput());

            expect(allocation.buildAllocationForCandidates).not.toHaveBeenCalled();
            expect(allocation.buildAllocation).toHaveBeenCalledWith('user-1', 'group-1', 20, expect.any(Date), expect.anything());
        });

        it('si ni el remitente solo ni junto al dependiente calzan exacto, rechaza igual que el caso de un solo usuario', async () => {
            const db = makeDb();
            const allocation = makeAllocation('exact_match', 'none');
            const charges = makeCharges();
            const service = new AutoApplyService(db, allocation, charges, makeGroups(), makeNotificationQueue());

            const result = await service.tryApply(baseInput({ candidateUserIds: ['user-1', 'user-2'], amount: 41 }));

            expect(result).toEqual({ applied: false, reason: 'strategy_changed_on_recheck' });
            expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
        });
    });

    describe('escalado a administrador de grupo', () => {
        it('alerta a cada administrador del grupo cuando un caso queda dudoso (falla un criterio 3-6)', async () => {
            const db = makeDb();
            const allocation = makeAllocation();
            const charges = makeCharges();
            const groups = makeGroups(['0991234567', '0997654321']);
            const notificationQueue = makeNotificationQueue();
            const service = new AutoApplyService(db, allocation, charges, groups, notificationQueue);

            await service.tryApply(baseInput({ transactionId: undefined }));
            await flushMicrotasks();

            expect(groups.getGroupAdminPhones).toHaveBeenCalledWith('group-1');
            expect(notificationQueue.enqueue).toHaveBeenCalledTimes(2);
            expect(notificationQueue.enqueue).toHaveBeenCalledWith('0991234567', expect.stringContaining('Nixon'), expect.any(Function), expect.objectContaining({ priority: 'high' }));
            expect(notificationQueue.enqueue).toHaveBeenCalledWith('0997654321', expect.stringContaining('Nixon'), expect.any(Function), expect.objectContaining({ priority: 'high' }));
        });

        it('no alerta a nadie cuando la autonomía está apagada a propósito (auto_apply_disabled)', async () => {
            const db = makeDb({ configRows: [{ enabled: false, daily_cap: 30 }] });
            const allocation = makeAllocation();
            const charges = makeCharges();
            const groups = makeGroups(['0991234567']);
            const notificationQueue = makeNotificationQueue();
            const service = new AutoApplyService(db, allocation, charges, groups, notificationQueue);

            await service.tryApply(baseInput());
            await flushMicrotasks();

            expect(groups.getGroupAdminPhones).not.toHaveBeenCalled();
            expect(notificationQueue.enqueue).not.toHaveBeenCalled();
        });

        it('con la autonomía apagada, el socio SIEMPRE recibe «en revisión» (también si la asignación es dudosa) y no se alerta al admin', async () => {
            for (const allocationResult of [undefined, { strategy: 'sequential_fill', allocations: [], leftoverAmount: 5, fullyCoveredChargeIds: [], partiallyCoveredChargeId: 'c1' }]) {
                const db: unknown = makeDb({ configRows: [{ enabled: false, daily_cap: 30 }], pendingPhone: '593999999999' });
                const groups = makeGroups(['0991234567']) as { getGroupAdminPhones: jest.Mock };
                const notificationQueue = makeNotificationQueue() as { enqueue: jest.Mock };
                const service = new AutoApplyService(db as never, makeAllocation() as never, makeCharges() as never, groups as never, notificationQueue as never);

                const result = await service.tryApply(baseInput(allocationResult ? { allocationResult } : {}) as never);
                await flushMicrotasks();

                expect(result).toEqual({ applied: false, reason: 'auto_apply_disabled' });
                expect(groups.getGroupAdminPhones).not.toHaveBeenCalled();
                expect(notificationQueue.enqueue).toHaveBeenCalledTimes(1);
                expect(notificationQueue.enqueue).toHaveBeenCalledWith('593999999999', expect.stringContaining('la administración registra cada pago a mano'), expect.any(Function), expect.objectContaining({ priority: 'high' }));
            }
        });

        it('no rompe nada si el grupo no tiene ningún administrador asignado todavía', async () => {
            const db = makeDb();
            const allocation = makeAllocation();
            const charges = makeCharges();
            const groups = makeGroups([]); // sin administradores
            const notificationQueue = makeNotificationQueue();
            const service = new AutoApplyService(db, allocation, charges, groups, notificationQueue);

            const result = await service.tryApply(baseInput({ transactionId: undefined }));
            await flushMicrotasks();

            expect(result).toEqual({ applied: false, reason: 'missing_transaction_id' });
            expect(notificationQueue.enqueue).not.toHaveBeenCalled();
        });
    });
});

describe('cuenta receptora', () => {
    it.each(['****123', 'otro10824', '1232208010824', ''])('no interpreta como coincidencia una extracción insegura: %s', (account) => {
        expect(matchesDestinationAccount(account, '2208010824')).toBe(false);
    });
});

it('acknowledges an inconsistent bank date for review without registering or confirming a payment', async()=>{
    const charges=makeCharges(),queue=makeNotificationQueue();
    const service=new AutoApplyService(makeDb({pendingPhone:'593999999999'}),makeAllocation(),charges,makeGroups(),queue);
    const result=await service.tryApply(baseInput({receiptDate:'2026-10-12',receivedAt:'2026-10-03T13:06:04Z'}));
    await flushMicrotasks();
    expect(result).toEqual({applied:false,reason:'date_out_of_range'});
    expect(charges.applyVoucherWithClient).not.toHaveBeenCalled();
    expect(queue.enqueue).toHaveBeenCalledWith('593999999999',expect.stringContaining('Todavía no está registrado'),expect.any(Function),expect.objectContaining({logIds:['log-1']}));
});

it('classifies a concurrent bank-reference conflict as a duplicate instead of a system failure',async()=>{
    const error=Object.assign(new Error('Esta referencia bancaria ya está registrada'),{code:'23505'});
    const charges=makeCharges({applyError:error}),queue=makeNotificationQueue();
    const service=new AutoApplyService(makeDb(),makeAllocation(),charges,makeGroups(),queue);
    expect(await service.tryApply(baseInput())).toEqual({applied:false,reason:'duplicate_receipt'});
    expect(queue.enqueue).not.toHaveBeenCalled();
});


describe('Pichincha destination suffix and account holder', () => {
    const context = { bankName: 'Banco Pichincha', destinationName: 'Andrade Vélez Nixon Josué', expectedName: 'NIXON JOSUE ANDRADE VELEZ' };
    it('accepts four printed digits with matching full holder name', () => {
        expect(matchesDestinationAccount('0824', '2208010824', context)).toBe(true);
    });
    it('accepts the printed Pichincha abbreviation only when the remaining initial matches the configured holder', () => {
        expect(matchesDestinationAccount('0824', '2208010824', { ...context, destinationName: 'Andrade Velez Nixon J...' })).toBe(true);
        expect(matchesDestinationAccount('0824', '2208010824', { ...context, destinationName: 'Andrade Velez Nixon P...' })).toBe(false);
        expect(matchesDestinationAccount('0824', '2208010824', { ...context, destinationName: 'Andrade Velez J...' })).toBe(false);
        expect(matchesDestinationAccount('0824', '2208010824', { ...context, destinationName: 'Andrade Velez Jonathan J...' })).toBe(false);
    });
    it.each([
        { ...context, destinationName: 'Andrade Velez Jonathan Ruben' },
        { ...context, destinationName: 'Andrade Velez' },
        { ...context, expectedName: undefined },
        { ...context, bankName: 'Banco Guayaquil' },
    ])('does not infer a correct destination from an unmatched holder or bank', invalid => {
        expect(matchesDestinationAccount('0824', '2208010824', invalid)).toBe(false);
    });
    it.each(['0825', '10824', '9999990824'])('does not accept a different suffix or a different full account: %s', account => {
        expect(matchesDestinationAccount(account, '2208010824', context)).toBe(false);
    });
    it('applies a receipt whose mask is omitted after rechecking group configuration under lock', async () => {
        const client = makeClient({ destinationAccount: '2208010824', destinationName: context.expectedName });
        const charges = makeCharges();
        const service = new AutoApplyService(makeDb({ client }), makeAllocation(), charges, makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput({ destinationAccount: '0824', destinationName: context.destinationName, bankName: context.bankName }))).toEqual({ applied: true, voucherId: 'voucher-1' });
        expect(charges.applyVoucherWithClient).toHaveBeenCalled();
    });
    it('can apply a receipt with the abbreviated Pichincha holder after the same locked recheck', async () => {
        const client = makeClient({ destinationAccount: '2208010824', destinationName: context.expectedName });
        const charges = makeCharges();
        const service = new AutoApplyService(makeDb({ client }), makeAllocation(), charges, makeGroups(), makeNotificationQueue());
        expect(await service.tryApply(baseInput({ destinationAccount: '0824', destinationName: 'Andrade Velez Nixon J...', bankName: context.bankName }))).toEqual({ applied: true, voucherId: 'voucher-1' });
        expect(charges.applyVoucherWithClient).toHaveBeenCalledTimes(1);
    });
});
