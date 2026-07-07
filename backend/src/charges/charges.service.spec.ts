import { ChargesService } from './charges.service';

function makeClient(overrides: Partial<{ intakeRows: any[]; chargeRows: any[] }> = {}) {
    const intakeRows = overrides.intakeRows ?? [];
    const chargeRows = overrides.chargeRows ?? [{ amount: '20.00', paid_amount: '0' }];

    const query = jest.fn((sql: string) => {
        if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) {
            return Promise.resolve();
        }
        if (sql.includes('SELECT image_path FROM whatsapp_receipt_intakes')) {
            return Promise.resolve({ rows: intakeRows });
        }
        if (sql.includes('INSERT INTO vouchers')) {
            return Promise.resolve({ rows: [{ id: 'voucher-1' }] });
        }
        if (sql.includes('SELECT amount, paid_amount FROM charges')) {
            return Promise.resolve({ rows: chargeRows });
        }
        if (sql.includes('INSERT INTO voucher_allocations')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('UPDATE charges')) {
            return Promise.resolve({ rows: [] });
        }
        if (sql.includes('UPDATE whatsapp_receipt_intakes SET voucher_id')) {
            return Promise.resolve({ rows: [] });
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

function baseDto(overrides: Partial<{ intakeId: string }> = {}) {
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
    it('sin intakeId, guarda el voucher con los valores por defecto de siempre (comportamiento sin cambios)', async () => {
        const client = makeClient();
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        await service.processBatchPayment(baseDto());

        const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers'));
        const params = insertCall[1];
        // orden: url, amount, notes, date, transactionId, originName, originAccount,
        // destinationName, destinationAccount, bankName, rawText, groupId, imageUrl, source, status
        expect(params[12]).toBeNull(); // image_url
        expect(params[13]).toBe('admin_manual'); // source
        expect(params[14]).toBe('manual'); // status

        const intakeUpdateCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes SET voucher_id'));
        expect(intakeUpdateCall).toBeUndefined();
    });

    it('con intakeId válido, clasifica el voucher como whatsapp_auto/auto_matched, guarda la imagen y marca el intake resuelto', async () => {
        const client = makeClient({ intakeRows: [{ image_path: '/app/storage/receipts/2026-07-06/x.jpg' }] });
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        const result = await service.processBatchPayment(baseDto({ intakeId: 'intake-1' }));

        const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers'));
        const params = insertCall[1];
        expect(params[12]).toBe('/app/storage/receipts/2026-07-06/x.jpg');
        expect(params[13]).toBe('whatsapp_auto');
        expect(params[14]).toBe('auto_matched');

        const intakeUpdateCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes SET voucher_id'));
        expect(intakeUpdateCall[1]).toEqual([result.voucherId, 'intake-1']);
    });

    it('con intakeId que no existe, cae en los valores por defecto sin romper (no marca ningún intake)', async () => {
        const client = makeClient({ intakeRows: [] });
        const service = new ChargesService(makeDb(client), makeNotificationQueue(), makeHumanization());

        await service.processBatchPayment(baseDto({ intakeId: 'intake-inexistente' }));

        const insertCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('INSERT INTO vouchers'));
        const params = insertCall[1];
        expect(params[13]).toBe('admin_manual');
        expect(params[14]).toBe('manual');

        // Igual se intenta marcar el intake (dto.intakeId sigue seteado) -- confirma
        // que no rompe aunque la fila no exista (UPDATE sin match no falla).
        const intakeUpdateCall = client.query.mock.calls.find(([sql]: [string]) => sql.includes('UPDATE whatsapp_receipt_intakes SET voucher_id'));
        expect(intakeUpdateCall).toBeDefined();
    });
});
