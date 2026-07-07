import { EventsService } from './events.service';

function makeDb(overrides: Partial<{
    voucherRows: any[];
    pendingRows: any[];
    notificationRows: any[];
    deletionRows: any[];
}> = {}) {
    const query = jest.fn().mockImplementation((sql: string) => {
        if (sql.includes('FROM vouchers v')) {
            return Promise.resolve({ rows: overrides.voucherRows ?? [] });
        }
        if (sql.includes('FROM charges') && sql.includes('user_id = ANY')) {
            return Promise.resolve({ rows: overrides.pendingRows ?? [] });
        }
        if (sql.includes('FROM notification_logs')) {
            return Promise.resolve({ rows: overrides.notificationRows ?? [] });
        }
        if (sql.includes('FROM voucher_deletions')) {
            return Promise.resolve({ rows: overrides.deletionRows ?? [] });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

describe('EventsService.listForGroupPeriod', () => {
    it('arma un evento de pago completo cuando no queda nada pendiente para los miembros del voucher', async () => {
        const db = makeDb({
            voucherRows: [{
                id: 'voucher-1', date: '2026-07-06', created_at: '2026-07-06T18:51:43.000Z',
                amount: '20.00', transaction_id: '40000001', bank_name: 'Banco Pichincha', source: 'auto_applied',
                user_ids: ['user-1'], member_names: ['Robles Cabrera Tania Maribel'], charge_count: 1,
            }],
            pendingRows: [], // sin pendientes
        });
        const service = new EventsService(db);

        const events = await service.listForGroupPeriod('group-1', '2026-07');

        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
            id: 'voucher-voucher-1',
            type: 'payment_full',
            amount: 20,
        });
        expect(events[0].subtitle).toContain('sin pendientes');
        expect(events[0].subtitle).toContain('40000001');
        expect(events[0].subtitle).toContain('automático');
    });

    it('arma un evento de pago parcial cuando queda saldo pendiente para el miembro', async () => {
        const db = makeDb({
            voucherRows: [{
                id: 'voucher-1', date: '2026-07-06', created_at: '2026-07-06T18:51:43.000Z',
                amount: '15.00', transaction_id: null, bank_name: null, source: 'admin_manual',
                user_ids: ['user-1'], member_names: ['Robles Cabrera Tania Maribel'], charge_count: 1,
            }],
            pendingRows: [{ user_id: 'user-1', pending: '5.00' }],
        });
        const service = new EventsService(db);

        const events = await service.listForGroupPeriod('group-1', '2026-07');

        expect(events[0].type).toBe('payment_partial');
        expect(events[0].subtitle).toContain('queda pendiente $5.00');
        expect(events[0].subtitle).toContain('registro manual');
    });

    it('une eventos de pago, notificación y borrado, y los ordena por fecha descendente', async () => {
        const db = makeDb({
            voucherRows: [{
                id: 'voucher-1', date: '2026-07-05', created_at: '2026-07-05T10:00:00.000Z',
                amount: '20.00', transaction_id: '111', bank_name: 'Pichincha', source: 'admin_manual',
                user_ids: ['user-1'], member_names: ['Nixon Andrade'], charge_count: 1,
            }],
            pendingRows: [],
            notificationRows: [{
                id: 'log-1', created_at: '2026-07-06T12:00:00.000Z', member_name: 'Tania Robles',
                message: 'no pudimos leer tu comprobante', subtype: 'receipt_processing_failed',
            }],
            deletionRows: [{
                id: 'del-1', deleted_at: '2026-07-07T08:00:00.000Z', amount: '10.00',
                reason: 'Comprobante duplicado', first_name: 'Jenny', second_name: 'Andrade',
            }],
        });
        const service = new EventsService(db);

        const events = await service.listForGroupPeriod('group-1', '2026-07');

        expect(events.map(e => e.type)).toEqual(['voucher_deleted', 'receipt_processing_failed', 'payment_full']);
        expect(events[0].subtitle).toContain('Comprobante duplicado');
        expect(events[1].subtitle).toContain('no pudimos leer');
    });

    it('no consulta cargos pendientes si no hay ningún voucher en el período (evita una query innecesaria)', async () => {
        const db = makeDb({ voucherRows: [] });
        const service = new EventsService(db);

        await service.listForGroupPeriod('group-1', '2026-07');

        const pendingCall = db.query.mock.calls.find(([sql]: [string]) => sql.includes('user_id = ANY'));
        expect(pendingCall).toBeUndefined();
    });
});
