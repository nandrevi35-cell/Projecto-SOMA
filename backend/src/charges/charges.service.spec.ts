import { ChargesService } from './charges.service';
import { ChargesSuspensionService } from './charges-suspension.service';

function makeClient(overrides: Partial<{ intakeRows: any[]; chargeRows: any[]; duplicateVoucherRows: any[]; modulesConfig: any }> = {}) {
    const intakeRows = overrides.intakeRows ?? [];
    // Campos completos que ahora necesita applyVoucherWithClient para el cálculo de multa.
    const chargeRows = overrides.chargeRows ?? [{
        group_id: 'group-1',
        amount: '20.00', paid_amount: '0', fine_amount: '0',
        type: 'fee', loan_id: null, due_date: new Date().toISOString(),
        period: '2026-07', user_id: 'user-1',
    }];
    const duplicateVoucherRows = overrides.duplicateVoucherRows ?? [];

    const query = jest.fn((sql: string) => {
        if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) {
            return Promise.resolve();
        }
        if (sql.includes('SELECT image_path FROM whatsapp_receipt_intakes')) {
            return Promise.resolve({ rows: intakeRows });
        }
        if (sql.includes('SELECT id, amount, date FROM vouchers')) {
            return Promise.resolve({ rows: duplicateVoucherRows });
        }
        if (sql.includes('JOIN group_members gm')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('INSERT INTO vouchers')) {
            return Promise.resolve({ rows: [{ id: 'voucher-1' }] });
        }
        // Nuevo SELECT expandido (incluye type, loan_id, due_date, period, user_id, fine_amount).
        if (sql.includes('FROM charges WHERE id = $1 FOR UPDATE')) {
            return Promise.resolve({ rows: chargeRows });
        }
        if (sql.includes('INSERT INTO voucher_allocations')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('UPDATE charges')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('UPDATE vouchers SET notes')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('INSERT INTO charges')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('UPDATE whatsapp_receipt_intakes SET voucher_id')) {
            return Promise.resolve({ rows: [] });
        }
        // computeLiveFineForCharge: la cuota por defecto no está vencida (due_date = hoy)
        // así que nunca llega a pedir modules_config; si llegara, devuelve sin multa configurada.
        if (sql.includes('modules_config FROM savings_groups')) {
            return Promise.resolve({ rows: [{ modules_config: overrides.modulesConfig ?? {} }] });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });

    return { query, release: jest.fn() };
}

function makeDb(client: ReturnType<typeof makeClient>) {
    // El fallback de `query` (además de `getClient`) es para notifyReceiptStatus, que
    // corre fire-and-forget fuera de la transacción -- con rows: [] no encuentra
    // identidad y no intenta notificar nada, sin romper el test.
    return { getClient: jest.fn().mockResolvedValue(client), query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
}

function makeNotificationQueue() {
    return { enqueue: jest.fn() } as any;
}

function makeHumanization() {
    return { getResponse: jest.fn().mockReturnValue({ text: 'mock', delaySeconds: 15, type: 'receipt_registered_full' }) } as any;
}

function baseDto(overrides: Record<string, any> = {}) {
    return {
        charges: [{ id: 'charge-1', amount: 20, fine: 0 }],
        voucherUrl: '',
        notes: 'test',
        paidAt: new Date('2026-07-06').toISOString(),
        groupId: 'group-1',
        ...overrides,
    };
}

describe('ChargesService.processBatchPayment', () => {
    it('conserva el cálculo exacto de la multa y la nota sin cambiar el dinero asignado', async () => {
        const client = makeClient({
            chargeRows: [{
                group_id: 'group-1', amount: '10.00', paid_amount: '0', fine_amount: '0',
                type: 'fee', loan_id: null, due_date: '2026-05-15T12:00:00.000Z',
                period: '2026-05', user_id: 'user-1',
            }],
            modulesConfig: { fees: { fineType: 'step_cumulative', fineInitialPercentage: 5, fineDailyPercentageStep: 10 } },
        });
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        await service.processBatchPayment(baseDto({
            charges: [{ id: 'charge-1', amount: 16.5, fine: 6.5 }],
            paidAt: '2026-05-22T12:00:00.000Z', notes: 'Pago verificado',
        }));

        const allocation = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO voucher_allocations')) as any[];
        expect(allocation[1].slice(2)).toEqual([16.5, 6.5]);
        const noteUpdate = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE vouchers SET notes')) as any[];
        const metadata = JSON.parse(noteUpdate[1][0]);
        expect(metadata.originalNote).toBe('Pago verificado');
        expect(metadata.fineAssessments['charge-1']).toMatchObject({
            base: 10, days: 7, fineType: 'step_cumulative', calculatedTotal: 6.5,
            alreadyPaid: 0, paidNow: 6.5, frozenNow: 0, sourceType: 'fee',
            sourcePeriod: '2026-05', frozenPeriod: '2026-05',
        });
    });

    it('conserva el importe congelado de una multa no pagada sin sumarlo al comprobante', async () => {
        const client = makeClient({
            chargeRows: [{
                group_id: 'group-1', amount: '10.00', paid_amount: '0', fine_amount: '0',
                type: 'fee', loan_id: null, due_date: '2026-05-15T12:00:00.000Z',
                period: '2026-05', user_id: 'user-1',
            }],
            modulesConfig: { fees: { fineType: 'step_cumulative', fineInitialPercentage: 5, fineDailyPercentageStep: 10 } },
        });
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        await service.processBatchPayment(baseDto({
            charges: [{ id: 'charge-1', amount: 10, fine: 0 }],
            paidAt: '2026-05-22T12:00:00.000Z', notes: JSON.stringify({ method: 'auto_apply' }),
        }));

        const allocation = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO voucher_allocations')) as any[];
        expect(allocation[1].slice(2)).toEqual([10, 0]);
        const frozen = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO charges')) as any[];
        expect(frozen[1][2]).toBe(6.5);
        const noteUpdate = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE vouchers SET notes')) as any[];
        const metadata = JSON.parse(noteUpdate[1][0]);
        expect(metadata.method).toBe('auto_apply');
        expect(metadata.fineAssessments['charge-1']).toMatchObject({
            base: 10, days: 7, calculatedTotal: 6.5, paidNow: 0,
            frozenNow: 6.5, frozenPeriod: '2026-05',
        });
    });

    it('sin intakeId, guarda el voucher con los valores por defecto de siempre (comportamiento sin cambios)', async () => {
        const client = makeClient();
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        await service.processBatchPayment(baseDto());

        const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers')) as any[] | undefined;
        const params = insertCall?.[1] as any[] | undefined;
        // orden: url, amount, notes, date, transactionId, originName, originAccount,
        // destinationName, destinationAccount, bankName, rawText, groupId, imageUrl, source, status
        expect(params?.[12]).toBeNull(); // image_url
        expect(params?.[13]).toBe('admin_manual'); // source
        expect(params?.[14]).toBe('manual'); // status

        const intakeUpdateCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes SET voucher_id')) as any[] | undefined;
        expect(intakeUpdateCall).toBeUndefined();
    });

    it('con intakeId válido, clasifica el voucher como whatsapp_auto/auto_matched, guarda la imagen y marca el intake resuelto', async () => {
        const client = makeClient({ intakeRows: [{ image_path: '/app/storage/receipts/2026-07-06/x.jpg' }] });
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        const result = await service.processBatchPayment(baseDto({ intakeId: 'intake-1' }));

        const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers')) as any[] | undefined;
        const params = insertCall?.[1] as any[] | undefined;
        expect(params?.[12]).toBe('/app/storage/receipts/2026-07-06/x.jpg');
        expect(params?.[13]).toBe('whatsapp_auto');
        expect(params?.[14]).toBe('auto_matched');

        const intakeUpdateCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes SET voucher_id')) as any[] | undefined;
        expect(intakeUpdateCall?.[1]).toEqual([result.voucherId, 'intake-1']);
    });

    it('con intakeId que no existe, cae en los valores por defecto sin romper (no marca ningún intake)', async () => {
        const client = makeClient({ intakeRows: [] });
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        await service.processBatchPayment(baseDto({ intakeId: 'intake-inexistente' }));

        const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers')) as any[] | undefined;
        const params = insertCall?.[1] as any[] | undefined;
        expect(params?.[13]).toBe('admin_manual');
        expect(params?.[14]).toBe('manual');

        // Igual se intenta marcar el intake (dto.intakeId sigue seteado) -- confirma
        // que no rompe aunque la fila no exista (UPDATE sin match no falla).
        const intakeUpdateCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes SET voucher_id')) as any[] | undefined;
        expect(intakeUpdateCall).toBeDefined();
    });

    it('marca como regularización el capital de un socio suspendido sin cambiar el cargo original', async () => {
        const client = makeClient();
        client.query.mockImplementation((sql: string) => {
            if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) return Promise.resolve();
            if (sql.includes('SELECT id, amount, date FROM vouchers')) return Promise.resolve({ rows: [] });
            if (sql.includes('JOIN group_members gm')) return Promise.resolve({ rows: [{ id: 'charge-1' }] });
            if (sql.includes('INSERT INTO vouchers')) return Promise.resolve({ rows: [{ id: 'voucher-1' }] });
            if (sql.includes('FROM charges WHERE id = $1 FOR UPDATE')) return Promise.resolve({ rows: [{
                group_id: 'group-1', amount: '20.00', paid_amount: '0', fine_amount: '0',
                type: 'loan_capital', loan_id: 'loan-1', due_date: new Date().toISOString(), period: '2026-07', user_id: 'user-1',
            }] });
            if (sql.includes('INSERT INTO voucher_allocations') || sql.includes('UPDATE charges')) return Promise.resolve({ rows: [] });
            throw new Error(`Unexpected query: ${sql}`);
        });
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        await service.processBatchPayment(baseDto({ notes: JSON.stringify({ method: 'auto_apply' }), paidAt: '2026-09-15T15:00:00.000Z' }));

        const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers')) as any[];
        const metadata = JSON.parse(insertCall[1][2]);
        expect(metadata.regularizationPeriod).toBe('2026-09');
        expect(metadata.regularizationChargeIds).toEqual(['charge-1']);
    });

    describe('comprobante único (anti-duplicado)', () => {
        it('rechaza el pago si ya existe un voucher con el mismo N° de comprobante y banco', async () => {
            const client = makeClient({
                duplicateVoucherRows: [{ id: 'voucher-viejo', amount: '20.00', date: '2026-06-01T00:00:00.000Z' }],
            });
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            await expect(
                service.processBatchPayment(baseDto({ transactionId: '40000001', bankName: 'Banco Pichincha' })),
            ).rejects.toThrow(/ya fue registrado/);

            // Nunca llega a insertar un voucher nuevo, y la transacción se revierte.
            const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers'));
            expect(insertCall).toBeUndefined();
            expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        });

        it('permite el pago si el N° de comprobante coincide pero el banco es distinto', async () => {
            const client = makeClient({ duplicateVoucherRows: [] }); // COALESCE(bank_name,'') = COALESCE($2,'') ya filtra por banco en la query real
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            const result = await service.processBatchPayment(baseDto({ transactionId: '40000001', bankName: 'Banco Guayaquil' }));

            expect(result.success).toBe(true);
        });

        it('no valida nada si no viene N° de comprobante (comportamiento sin cambios para pagos manuales)', async () => {
            const client = makeClient();
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            const result = await service.processBatchPayment(baseDto());

            expect(result.success).toBe(true);
            const dupCheckCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('SELECT id, amount, date FROM vouchers'));
            expect(dupCheckCall).toBeUndefined();
        });

        it('guarda receipt_date en el voucher cuando viene en el DTO', async () => {
            const client = makeClient();
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            await service.processBatchPayment(baseDto({ receiptDate: '2026-07-05' }));

            const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers')) as any[] | undefined;
            const params = insertCall?.[1] as any[] | undefined;
            expect(params?.[15]).toBe('2026-07-05'); // receipt_date
        });
    });

    describe('abonos parciales y validación de saldos', () => {
        it('registra un aporte parcial y conserva el cargo como parcial', async () => {
            const client = makeClient();
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            await service.processBatchPayment(baseDto({ charges: [{ id: 'charge-1', amount: 5, fine: 0 }] }));

            const update = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE charges') && sql.includes('paid_amount = $2')) as any[];
            expect(update[1].slice(0, 3)).toEqual(['partial', 5, 0]);
        });

        it('conserva las multas pagadas anteriormente sin confundirlas con capital pagado', async () => {
            const client = makeClient({ chargeRows: [{
                group_id: 'group-1', amount: '20', paid_amount: '8', fine_amount: '2',
                type: 'fee', loan_id: null, due_date: '2026-12-01', period: '2026-12', user_id: 'user-1',
            }] });
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            await service.processBatchPayment(baseDto({ charges: [{ id: 'charge-1', amount: 4, fine: 0 }] }));

            const update = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE charges') && sql.includes('paid_amount = $2')) as any[];
            expect(update[1].slice(0, 3)).toEqual(['partial', 12, 2]);
        });

        it('marca pagado al completar el capital aunque existan multas pagadas acumuladas', async () => {
            const client = makeClient({ chargeRows: [{
                group_id: 'group-1', amount: '20', paid_amount: '8', fine_amount: '2',
                type: 'fee', loan_id: null, due_date: '2026-12-01', period: '2026-12', user_id: 'user-1',
            }] });
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            await service.processBatchPayment(baseDto({ charges: [{ id: 'charge-1', amount: 14, fine: 0 }] }));

            const update = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE charges') && sql.includes('paid_amount = $2')) as any[];
            expect(update[1].slice(0, 3)).toEqual(['paid', 22, 2]);
        });

        it('rechaza un abono que excede el capital pendiente y revierte toda la transacción', async () => {
            const client = makeClient();
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            await expect(service.processBatchPayment(baseDto({ charges: [{ id: 'charge-1', amount: 20.01, fine: 0 }] })))
                .rejects.toThrow(/supera su saldo pendiente/);
            expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        });

        it('rechaza cargos de otro grupo', async () => {
            const client = makeClient({ chargeRows: [{
                group_id: 'group-2', amount: '20', paid_amount: '0', fine_amount: '0',
                type: 'fee', loan_id: null, due_date: '2026-12-01', period: '2026-12', user_id: 'user-1',
            }] });
            const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

            await expect(service.processBatchPayment(baseDto())).rejects.toThrow(/no pertenece a este grupo/);
            expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        });
    });
});

describe('ChargesService.notifyReceiptStatus', () => {
    function makeDbForNotify(overrides: Partial<{ pending: number; perUserRows: any[]; dependentUsers: Record<string, any> }> = {}) {
        const perUserRows = overrides.perUserRows ?? [{ user_id: 'user-1', amount: '20', fine_total: '0' }];
        const dependentUsers = overrides.dependentUsers ?? {};
        const query = jest.fn().mockImplementation((sql: string, params?: any[]) => {
            if (sql.includes('FROM whatsapp_receipt_intakes i') && sql.includes('matched_user_id')) {
                return Promise.resolve({ rows: [{ user_id: 'user-1', phone: '593999999999', first_name: 'Nixon' }] });
            }
            if (sql.includes('GROUP BY c.user_id')) {
                return Promise.resolve({ rows: perUserRows });
            }
            if (sql.includes('AS pending')) {
                return Promise.resolve({ rows: [{ pending: overrides.pending ?? 0 }] });
            }
            if (sql.includes('SELECT telefono, first_name FROM users WHERE id')) {
                const userId = params?.[0];
                return Promise.resolve({ rows: dependentUsers[userId] ? [dependentUsers[userId]] : [] });
            }
            if (sql.includes('INSERT INTO notification_logs')) {
                return Promise.resolve({ rows: [{ id: 'log-1' }] });
            }
            if (sql.includes('UPDATE whatsapp_receipt_intakes SET notified_at')) {
                return Promise.resolve({ rows: [] });
            }
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query, getClient: jest.fn() } as any;
    }

    it('agrega la frase de multa cerrada cuando el pago saldó un cargo con fine_amount > 0', async () => {
        const db = makeDbForNotify({ pending: 0, perUserRows: [{ user_id: 'user-1', amount: '20', fine_total: '5' }] });
        const humanization = { getResponse: jest.fn().mockReturnValue({ text: 'Tu pago fue registrado.', delaySeconds: 15, type: 'receipt_registered_full' }) };
        const notificationQueue = makeNotificationQueue();
        const service = new ChargesService(db, notificationQueue, humanization as any);

        await service.notifyReceiptStatus('intake-1', 'group-1', 'voucher-1');

        expect(humanization.getResponse).toHaveBeenCalledWith('receipt_registered_full', expect.objectContaining({
            amount: 20, paidFineAmount: 5,
        }));
        expect(notificationQueue.enqueue).toHaveBeenCalledWith('593999999999', 'Tu pago fue registrado.', expect.any(Function), { priority: 'high', delaySeconds: 15 });
    });

    it('no agrega nada si ningún cargo pagado tenía multa', async () => {
        const db = makeDbForNotify({ pending: 0, perUserRows: [{ user_id: 'user-1', amount: '20', fine_total: '0' }] });
        const humanization = { getResponse: jest.fn().mockReturnValue({ text: 'Tu pago fue registrado.', delaySeconds: 15, type: 'receipt_registered_full' }) };
        const notificationQueue = makeNotificationQueue();
        const service = new ChargesService(db, notificationQueue, humanization as any);

        await service.notifyReceiptStatus('intake-1', 'group-1', 'voucher-1');

        expect(notificationQueue.enqueue).toHaveBeenCalledWith(
            '593999999999',
            'Tu pago fue registrado.',
            expect.any(Function),
            { priority: 'high', delaySeconds: 15 },
        );
    });

    it('notifica también al dependiente cuyo cargo se pagó en el mismo comprobante, con su propio monto y aclarando quién pagó', async () => {
        const db = makeDbForNotify({
            pending: 0,
            perUserRows: [
                { user_id: 'user-1', amount: '20.50', fine_total: '0' },
                { user_id: 'user-2', amount: '20.50', fine_total: '0' },
            ],
            dependentUsers: { 'user-2': { telefono: '0987654321', first_name: 'Ismael' } },
        });
        const humanization = { getResponse: jest.fn().mockReturnValue({ text: 'Tu pago fue registrado.', delaySeconds: 15, type: 'receipt_registered_full' }) };
        const notificationQueue = makeNotificationQueue();
        const service = new ChargesService(db, notificationQueue, humanization as any);

        await service.notifyReceiptStatus('intake-1', 'group-1', 'voucher-1');

        expect(notificationQueue.enqueue).toHaveBeenCalledWith(
            '593999999999',
            'Tu pago fue registrado.',
            expect.any(Function),
            { priority: 'high', delaySeconds: 15 },
        );
        expect(humanization.getResponse).toHaveBeenCalledWith('receipt_registered_full', expect.objectContaining({
            firstName: 'Ismael', amount: 20.5, paidBy: 'Nixon',
        }));
        expect(notificationQueue.enqueue).toHaveBeenCalledWith('0987654321', 'Tu pago fue registrado.', expect.any(Function), { priority: 'high', delaySeconds: 15 });
    });

    it('si el dependiente no tiene teléfono propio registrado, no intenta notificarle (pero sí al remitente)', async () => {
        const db = makeDbForNotify({
            pending: 0,
            perUserRows: [
                { user_id: 'user-1', amount: '20.50', fine_total: '0' },
                { user_id: 'user-2', amount: '20.50', fine_total: '0' },
            ],
            dependentUsers: {},
        });
        const humanization = { getResponse: jest.fn().mockReturnValue({ text: 'Tu pago fue registrado.', delaySeconds: 15, type: 'receipt_registered_full' }) };
        const notificationQueue = makeNotificationQueue();
        const service = new ChargesService(db, notificationQueue, humanization as any);

        await service.notifyReceiptStatus('intake-1', 'group-1', 'voucher-1');

        expect(notificationQueue.enqueue).toHaveBeenCalledTimes(1);
        expect(notificationQueue.enqueue).toHaveBeenCalledWith(
            '593999999999',
            'Tu pago fue registrado.',
            expect.any(Function),
            { priority: 'high', delaySeconds: 15 },
        );
    });
});

describe('ChargesService.deleteVoucherById', () => {
    function makeClientForDelete(overrides: Partial<{ voucherRows: any[]; allocationRows: any[]; chargeRows: any[] }> = {}) {
        const query = jest.fn().mockImplementation((sql: string) => {
            if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) {
                return Promise.resolve();
            }
            if (sql.includes('SELECT * FROM vouchers WHERE id')) {
                return Promise.resolve({ rows: overrides.voucherRows ?? [{ id: 'voucher-1', group_id: 'group-1', amount: '20.00' }] });
            }
            if (sql.includes('SELECT * FROM voucher_allocations WHERE voucher_id')) {
                return Promise.resolve({ rows: overrides.allocationRows ?? [{ id: 'alloc-1', charge_id: 'charge-1', amount: '20.00' }] });
            }
            if (sql.includes('SELECT * FROM charges WHERE id')) {
                return Promise.resolve({ rows: overrides.chargeRows ?? [{ id: 'charge-1', user_id: 'user-1', amount: '20.00', paid_amount: '20.00' }] });
            }
            if (sql.includes('UPDATE charges SET')) {
                return Promise.resolve({ rows: [] });
            }
            if (sql.includes('INSERT INTO voucher_deletions')) {
                return Promise.resolve({ rows: [] });
            }
            if (sql.includes('UPDATE whatsapp_receipt_intakes') && sql.includes('SET dismissed_at')) {
                return Promise.resolve({ rows: [] });
            }
            if (sql.includes('DELETE FROM voucher_allocations') || sql.includes('DELETE FROM vouchers')) {
                return Promise.resolve({ rows: [] });
            }
            // Búsqueda de cargos type='fine' congelados al revertir un voucher --
            // por defecto no hay ninguno, así que los tests existentes no cambian.
            if (sql.includes('fc.type = \'fine\'') && sql.includes('source_charge_id IS NOT NULL')) {
                return Promise.resolve({ rows: [] });
            }
            if (sql.includes('DELETE FROM charges WHERE id')) {
                return Promise.resolve({ rows: [] });
            }
            throw new Error(`Unexpected client query: ${sql}`);
        });
        return { query, release: jest.fn() };
    }

    function makeDbForDelete(client = makeClientForDelete()) {
        return {
            getClient: jest.fn().mockResolvedValue(client),
            query: jest.fn().mockImplementation((sql: string) => {
                if (sql.includes('SELECT first_name, telefono FROM users')) {
                    return Promise.resolve({ rows: [{ first_name: 'Nixon', telefono: '593999999999' }] });
                }
                if (sql.includes('SELECT name FROM savings_groups')) {
                    return Promise.resolve({ rows: [{ name: 'Grupo Test' }] });
                }
                if (sql.includes('INSERT INTO notification_logs')) {
                    return Promise.resolve({ rows: [{ id: 'log-1' }] });
                }
                if (sql.includes('UPDATE notification_logs')) {
                    return Promise.resolve({ rows: [] });
                }
                throw new Error(`Unexpected pool query: ${sql}`);
            }),
        } as any;
    }

    it('borra el voucher dentro de una transacción con BEGIN/COMMIT y locks FOR UPDATE', async () => {
        const client = makeClientForDelete();
        const db = makeDbForDelete(client);
        const service = new ChargesService(db, makeNotificationQueue(), makeHumanization());

        await service.deleteVoucherById('voucher-1', 'Comprobante duplicado', 'admin');

        expect(client.query).toHaveBeenCalledWith('BEGIN');
        expect(client.query).toHaveBeenCalledWith('COMMIT');
        expect(client.query.mock.calls.some(([sql]: [string]) => sql.includes('FOR UPDATE') && sql.includes('vouchers'))).toBe(true);
        expect(client.query.mock.calls.some(([sql]: [string]) => sql.includes('FOR UPDATE') && sql.includes('charges'))).toBe(true);
        expect(client.release).toHaveBeenCalled();
    });

    it('hace ROLLBACK y libera el client si algo falla a mitad del borrado', async () => {
        const client = makeClientForDelete();
        client.query.mockImplementation((sql: string) => {
            if (sql.includes('BEGIN')) return Promise.resolve();
            if (sql.includes('SELECT * FROM vouchers WHERE id')) return Promise.resolve({ rows: [{ id: 'voucher-1', group_id: 'group-1', amount: '20.00' }] });
            if (sql.includes('SELECT * FROM voucher_allocations WHERE voucher_id')) return Promise.resolve({ rows: [{ id: 'alloc-1', charge_id: 'charge-1', amount: '20.00' }] });
            if (sql.includes('SELECT * FROM charges WHERE id')) throw new Error('DB caída');
            if (sql.includes('ROLLBACK')) return Promise.resolve();
            return Promise.resolve({ rows: [] });
        });
        const db = makeDbForDelete(client);
        const service = new ChargesService(db, makeNotificationQueue(), makeHumanization());

        await expect(service.deleteVoucherById('voucher-1')).rejects.toThrow('DB caída');

        expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        expect(client.release).toHaveBeenCalled();
    });

    it('audita el borrado (voucher_deletions) con el motivo y quién lo borró antes de eliminar', async () => {
        const client = makeClientForDelete();
        const db = makeDbForDelete(client);
        const service = new ChargesService(db, makeNotificationQueue(), makeHumanization());

        await service.deleteVoucherById('voucher-1', 'Comprobante duplicado', 'admin');

        const auditCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO voucher_deletions'));
        expect(auditCall).toBeDefined();
        expect(auditCall[1]).toEqual(['voucher-1', 'group-1', 'user-1', 20, 'Comprobante duplicado', 'admin']);
    });

    it('descarta el comprobante de WhatsApp que originó el voucher, para que no vuelva a aparecer como detectado', async () => {
        // whatsapp_receipt_intakes.voucher_id tiene ON DELETE SET NULL -- sin marcar el
        // intake como descartado, borrar el voucher lo dejaría "pendiente" de nuevo.
        const client = makeClientForDelete();
        const db = makeDbForDelete(client);
        const service = new ChargesService(db, makeNotificationQueue(), makeHumanization());

        await service.deleteVoucherById('voucher-1', 'Comprobante duplicado', 'admin');

        const dismissCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes') && sql.includes('SET dismissed_at'));
        expect(dismissCall).toBeDefined();
        expect(dismissCall[1]).toEqual(['admin', 'Comprobante duplicado', 'voucher-1']);
    });

    it('usa "Sin motivo especificado" si no se pasa ningún motivo', async () => {
        const client = makeClientForDelete();
        const db = makeDbForDelete(client);
        const service = new ChargesService(db, makeNotificationQueue(), makeHumanization());

        await service.deleteVoucherById('voucher-1');

        const auditCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO voucher_deletions'));
        expect(auditCall[1][4]).toBe('Sin motivo especificado');
    });

    it('notifica al miembro afectado con el motivo del borrado', async () => {
        const client = makeClientForDelete();
        const db = makeDbForDelete(client);
        const notificationQueue = makeNotificationQueue();
        const service = new ChargesService(db, notificationQueue, makeHumanization());

        await service.deleteVoucherById('voucher-1', 'Comprobante duplicado', 'admin');
        await new Promise((resolve) => setImmediate(resolve)); // notifyVoucherDeleted es fire-and-forget

        expect(notificationQueue.enqueue).toHaveBeenCalledWith(
            '593999999999',
            expect.stringContaining('Comprobante duplicado'),
            expect.any(Function),
            { priority: 'high' },
        );
    });

    it('audita y notifica a CADA miembro afectado cuando el voucher cubre cargos de más de uno', async () => {
        const client = makeClientForDelete({
            allocationRows: [
                { id: 'alloc-1', charge_id: 'charge-1', amount: '15.00' },
                { id: 'alloc-2', charge_id: 'charge-2', amount: '5.00' },
            ],
        });
        // Dos cargos, dos usuarios distintos -- la 1ra llamada a "SELECT * FROM charges" es para charge-1, la 2da para charge-2.
        let chargeCallCount = 0;
        const originalQuery = client.query.getMockImplementation()!;
        client.query.mockImplementation((sql: string, params?: any[]) => {
            if (sql.includes('SELECT * FROM charges WHERE id')) {
                chargeCallCount++;
                if (chargeCallCount === 1) return Promise.resolve({ rows: [{ id: 'charge-1', user_id: 'user-1', amount: '15.00', paid_amount: '15.00' }] });
                return Promise.resolve({ rows: [{ id: 'charge-2', user_id: 'user-2', amount: '5.00', paid_amount: '5.00' }] });
            }
            return originalQuery(sql, params);
        });
        const db = makeDbForDelete(client);
        const notificationQueue = makeNotificationQueue();
        const service = new ChargesService(db, notificationQueue, makeHumanization());

        await service.deleteVoucherById('voucher-1', 'Comprobante duplicado', 'admin');
        await new Promise((resolve) => setImmediate(resolve));

        const auditCalls = client.query.mock.calls.filter(([sql]: [string]) => sql.includes('INSERT INTO voucher_deletions'));
        expect(auditCalls).toHaveLength(2);
        expect(auditCalls.map((c: any) => c[1][2]).sort()).toEqual(['user-1', 'user-2']);
        expect(auditCalls.map((c: any) => c[1][3]).sort((a: number, b: number) => a - b)).toEqual([5, 15]);

        // notifyVoucherDeleted usa this.db.query (el pool), que en este mock siempre
        // devuelve el mismo teléfono/nombre -- alcanza con confirmar que se llamó 2 veces.
        expect(notificationQueue.enqueue).toHaveBeenCalledTimes(2);
    });
});

describe('ChargesService.deleteCharge', () => {
    it('rechaza borrar un cargo que ya tiene un pago registrado (voucher_allocations)', async () => {
        const db = {
            query: jest.fn().mockImplementation((sql: string) => {
                if (sql.includes('SELECT 1 FROM voucher_allocations WHERE charge_id')) {
                    return Promise.resolve({ rows: [{ x: 1 }] });
                }
                throw new Error(`Unexpected query: ${sql}`);
            }),
        } as any;
        const service = new ChargesService(db, makeNotificationQueue(), makeHumanization());

        await expect(service.deleteCharge('charge-1')).rejects.toThrow(/ya tiene un pago registrado/);
    });

    it('borra un cargo sin pagos asociados normalmente', async () => {
        const db = {
            query: jest.fn().mockImplementation((sql: string) => {
                if (sql.includes('SELECT 1 FROM voucher_allocations WHERE charge_id')) {
                    return Promise.resolve({ rows: [] });
                }
                if (sql.includes('DELETE FROM charges WHERE id')) {
                    return Promise.resolve({ rows: [] });
                }
                throw new Error(`Unexpected query: ${sql}`);
            }),
        } as any;
        const service = new ChargesService(db, makeNotificationQueue(), makeHumanization());

        const result = await service.deleteCharge('charge-1');

        expect(result).toEqual({ success: true });
    });
});

describe('ChargesService.deleteVoucherAllocation', () => {
    function makeClientForAlloc(overrides: Partial<{ alloc: any; charge: any; allocFound: boolean }> = {}) {
        const alloc = overrides.alloc ?? { charge_id: 'c1', amount: '40' };
        const charge = overrides.charge ?? { amount: '100', paid_amount: '100' };
        const allocFound = overrides.allocFound ?? true;
        const query = jest.fn((sql: string) => {
            if (/BEGIN|COMMIT|ROLLBACK/.test(sql)) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT * FROM voucher_allocations WHERE id')) return Promise.resolve({ rows: allocFound ? [alloc] : [] });
            if (sql.includes('DELETE FROM voucher_allocations')) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT amount, paid_amount FROM charges')) return Promise.resolve({ rows: [charge] });
            if (sql.includes('paid_amount = $1')) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT v.url FROM vouchers')) return Promise.resolve({ rows: [] });
            if (sql.includes('voucher_url = $1')) return Promise.resolve({ rows: [] });
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query, release: jest.fn() };
    }
    const makeDbAlloc = (client: any) => ({ getClient: jest.fn().mockResolvedValue(client), query: jest.fn().mockResolvedValue({ rows: [] }) } as any);

    it('recalcula paid_amount/status al quitar una asignación (queda partial)', async () => {
        const client = makeClientForAlloc({ alloc: { charge_id: 'c1', amount: '40' }, charge: { amount: '100', paid_amount: '100' } });
        const service = new ChargesService(makeDbAlloc(client), makeNotificationQueue(), makeHumanization());
        const res = await service.deleteVoucherAllocation('alloc-1');
        expect(res).toEqual({ success: true, newPaid: 60, newStatus: 'partial' });
    });

    it('usa el flag booleano aparte en el UPDATE (fix del bug de $2 reusado)', async () => {
        const client = makeClientForAlloc({ charge: { amount: '100', paid_amount: '100' } });
        const service = new ChargesService(makeDbAlloc(client), makeNotificationQueue(), makeHumanization());
        await service.deleteVoucherAllocation('alloc-1');
        const updateCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('paid_amount = $1') && sql.includes('status = $2')) as any[] | undefined;
        expect(updateCall?.[0]).toContain('CASE WHEN $4');
        expect(updateCall?.[0]).not.toContain("$2 = 'paid'");
        expect((updateCall?.[1] as any[] | undefined)).toHaveLength(4);
        expect((updateCall?.[1] as any[] | undefined)?.[3]).toBe(false); // newStatus 'partial' -> flag false
    });

    it('newPaid llega a 0 -> pending', async () => {
        const client = makeClientForAlloc({ alloc: { charge_id: 'c1', amount: '100' }, charge: { amount: '100', paid_amount: '100' } });
        const service = new ChargesService(makeDbAlloc(client), makeNotificationQueue(), makeHumanization());
        const res = await service.deleteVoucherAllocation('alloc-1');
        expect(res).toEqual({ success: true, newPaid: 0, newStatus: 'pending' });
    });

    it('allocation inexistente -> error sin tocar cargos', async () => {
        const client = makeClientForAlloc({ allocFound: false });
        const service = new ChargesService(makeDbAlloc(client), makeNotificationQueue(), makeHumanization());
        const res = await service.deleteVoucherAllocation('missing');
        expect(res).toEqual({ error: 'Allocation not found' });
    });
});

describe('ChargesService.updateChargeStatus', () => {
    function makeClientForUpdate(overrides: Partial<{ current: any; found: boolean }> = {}) {
        const current = overrides.current ?? { amount: '100', paid_amount: '20', fine_amount: '0' };
        const found = overrides.found ?? true;
        const query = jest.fn((sql: string, params?: any[]) => {
            if (/BEGIN|COMMIT|ROLLBACK/.test(sql)) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT amount, paid_amount, fine_amount FROM charges')) return Promise.resolve({ rows: found ? [current] : [] });
            if (sql.includes('UPDATE charges SET status = $1')) return Promise.resolve({ rows: [{ type: 'fee', status: params![0] }] });
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query, release: jest.fn() };
    }
    const makeDbUpd = (client: any) => ({ getClient: jest.fn().mockResolvedValue(client), query: jest.fn().mockResolvedValue({ rows: [] }) } as any);
    const findUpdate = (client: any) => client.query.mock.calls.find(([s]: [string]) => s.includes('UPDATE charges SET status = $1'));

    it('acumula un pago parcial -> status partial', async () => {
        const client = makeClientForUpdate({ current: { amount: '100', paid_amount: '20' } });
        const service = new ChargesService(makeDbUpd(client), makeNotificationQueue(), makeHumanization());
        const res = await service.updateChargeStatus('c1', 'pending', 30);
        expect(res.status).toBe('partial');
        const call = findUpdate(client);
        expect(call[1][0]).toBe('partial');
        expect(call[1]).toContain(50); // 20 + 30
    });

    it('acumula hasta cubrir el total -> status paid', async () => {
        const client = makeClientForUpdate({ current: { amount: '100', paid_amount: '80' } });
        const service = new ChargesService(makeDbUpd(client), makeNotificationQueue(), makeHumanization());
        const res = await service.updateChargeStatus('c1', 'pending', 30);
        expect(res.status).toBe('paid'); // 80 + 30 = 110 >= 100
        const call = findUpdate(client);
        expect(call[1][0]).toBe('paid');
        expect(call[1]).toContain(110);
    });

    it('cargo inexistente -> error', async () => {
        const client = makeClientForUpdate({ found: false });
        const service = new ChargesService(makeDbUpd(client), makeNotificationQueue(), makeHumanization());
        const res = await service.updateChargeStatus('missing', 'paid', 10);
        expect(res).toEqual({ error: 'Charge not found' });
    });

    it('sin paidAmount solo cambia el status (no toca paid_amount)', async () => {
        const client = makeClientForUpdate({ current: { amount: '100', paid_amount: '0' } });
        const service = new ChargesService(makeDbUpd(client), makeNotificationQueue(), makeHumanization());
        await service.updateChargeStatus('c1', 'pending');
        const call = findUpdate(client);
        expect(call[0]).not.toContain('paid_amount');
        expect(call[1][0]).toBe('pending');
    });
});

describe('ChargesSuspensionService.deletePendingFeesForMember', () => {
    function makeClientForDelFees(overrides: Partial<{ candidates: any[]; allocByCharge: Record<string, boolean>; config: any }> = {}) {
        const candidates = overrides.candidates ?? [];
        const allocByCharge = overrides.allocByCharge ?? {};
        const config = overrides.config ?? { fees: { fineType: 'fixed', fineAmount: 5 } };
        const query = jest.fn((sql: string, params?: any[]) => {
            if (/BEGIN|COMMIT|ROLLBACK/.test(sql)) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT * FROM charges') && sql.includes("type IN ('fee'")) return Promise.resolve({ rows: candidates });
            if (sql.includes('SELECT 1 FROM voucher_allocations')) return Promise.resolve({ rows: allocByCharge[params![0]] ? [{ ok: 1 }] : [] });
            if (sql.includes('SELECT modules_config')) return Promise.resolve({ rows: [{ modules_config: config }] });
            if (sql.includes('INSERT INTO charges') && sql.includes("'fine'")) return Promise.resolve({ rows: [{ id: 'fine-x' }] });
            if (sql.includes('DELETE FROM charges')) return Promise.resolve({ rows: [] });
            if (sql.includes('INSERT INTO member_action_log')) return Promise.resolve({ rows: [] });
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query, release: jest.fn() };
    }
    const makeDbDF = (client: any) => ({ getClient: jest.fn().mockResolvedValue(client), query: jest.fn().mockResolvedValue({ rows: [] }) } as any);

    it('omite cargos con comprobante, borra el resto y congela multa de los vencidos', async () => {
        const candidates = [
            { id: 'A', type: 'fee', amount: '20', paid_amount: '0', fine_amount: '0', status: 'pending', due_date: '2026-06-15T20:00:00Z', period: '2026-06', interest_waived: false },
            { id: 'B', type: 'fee', amount: '20', paid_amount: '0', fine_amount: '0', status: 'pending', due_date: '2026-09-15T20:00:00Z', period: '2026-09', interest_waived: false },
            { id: 'C', type: 'fee', amount: '20', paid_amount: '0', fine_amount: '0', status: 'pending', due_date: '2026-06-15T20:00:00Z', period: '2026-07', interest_waived: false },
        ];
        const client = makeClientForDelFees({ candidates, allocByCharge: { A: true } });
        const service = new ChargesSuspensionService(makeDbDF(client));
        const res = await service.deletePendingFeesForMember('g1', 'u1', ['A', 'B', 'C'], 'admin', '2026-07-20');
        expect(res.skipped).toEqual([{ id: 'A', period: '2026-06' }]);
        expect(res.deleted).toBe(2);       // B y C (A tiene comprobante)
        expect(res.frozenFines).toBe(1);   // solo C está vencida (B vence en septiembre)
    });

    it('no borra nada si todos tienen comprobante', async () => {
        const candidates = [{ id: 'A', type: 'fee', amount: '20', paid_amount: '0', status: 'pending', due_date: '2026-06-15T20:00:00Z', period: '2026-06', interest_waived: false }];
        const client = makeClientForDelFees({ candidates, allocByCharge: { A: true } });
        const service = new ChargesSuspensionService(makeDbDF(client));
        const res = await service.deletePendingFeesForMember('g1', 'u1', ['A']);
        expect(res).toEqual({ deleted: 0, skipped: [{ id: 'A', period: '2026-06' }], frozenFines: 0 });
    });
});

describe('ChargesSuspensionService.undoMemberAction', () => {
    function makeClientForUndo(overrides: Partial<{ log: any; conflict: boolean }> = {}) {
        const log = overrides.log ?? null;
        const conflict = overrides.conflict ?? false;
        const query = jest.fn((sql: string) => {
            if (/BEGIN|COMMIT|ROLLBACK/.test(sql)) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT * FROM member_action_log WHERE id')) return Promise.resolve({ rows: log ? [log] : [] });
            if (sql.includes('SELECT 1 FROM charges WHERE group_id')) return Promise.resolve({ rows: conflict ? [{ ok: 1 }] : [] });
            if (sql.includes('UPDATE member_action_log SET undone_at')) return Promise.resolve({ rows: [] });
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query, release: jest.fn() };
    }
    const makeDbUndo = (client: any) => ({ getClient: jest.fn().mockResolvedValue(client), query: jest.fn().mockResolvedValue({ rows: [] }) } as any);
    const svc = (client: any) => new ChargesSuspensionService(makeDbUndo(client));

    it('registro inexistente -> NotFound', async () => {
        await expect(svc(makeClientForUndo({ log: null })).undoMemberAction('x')).rejects.toThrow('Registro de acción no encontrado');
    });

    it('acción ya deshecha -> conflicto', async () => {
        const log = { undone_at: '2026-01-01', action_type: 'delete_pending_fees', snapshot: {} };
        await expect(svc(makeClientForUndo({ log })).undoMemberAction('x')).rejects.toThrow('ya fue deshecha');
    });

    it('tipo de acción desconocido -> conflicto', async () => {
        const log = { undone_at: null, action_type: 'bogus', snapshot: {} };
        await expect(svc(makeClientForUndo({ log })).undoMemberAction('x')).rejects.toThrow('Tipo de acción desconocido');
    });

    it('todo-o-nada: si se generó un cargo nuevo del mismo periodo/tipo, rechaza', async () => {
        const log = { undone_at: null, action_type: 'delete_pending_fees', snapshot: { charges: [{ group_id: 'g', user_id: 'u', period: '2026-06', type: 'fee', id: 'c1' }], frozenFines: [] } };
        await expect(svc(makeClientForUndo({ log, conflict: true })).undoMemberAction('x')).rejects.toThrow('ya existe otro cargo');
    });
});
