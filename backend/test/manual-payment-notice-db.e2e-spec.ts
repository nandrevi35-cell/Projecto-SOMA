import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { rowsOf } from '../src/capital/group-cash';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

// Pago registrado a mano con "Avisar al socio": pasa por el mismo outbox que las
// confirmaciones de comprobantes (sin intake), y a un socio suspendido le dice TODO lo que le
// falta, no solo hasta este mes. Sin la opción no se avisa nada, como antes.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Aviso de pagos registrados a mano (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    let groupId: string;
    let ana: string;
    let beto: string;

    const user = async (name: string, phone: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
         VALUES ($1, 'Prueba', $2, $3, 'x', true, $4) RETURNING id`,
        [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name}-${randomUUID().slice(0, 8)}@test.local`, phone],
    ))[0].id;
    const charge = async (userId: string, type: string, amount: number, period: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
        [groupId, userId, type, amount, `${period}-16T04:59:59.999Z`, period],
    ))[0].id;
    const outbox = async () => rowsOf<{ voucher_id: string; intake_id: string | null; completed_at: string | null }>(
        await db.query('SELECT voucher_id, intake_id, completed_at FROM receipt_notification_outbox WHERE group_id = $1', [groupId]),
    );
    const waitSent = async (voucherId: string) => {
        for (let i = 0; i < 50; i++) {
            if ((await outbox()).find((r) => r.voucher_id === voucherId)?.completed_at) return;
            await charges.dispatchReceiptNotifications();
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error('El aviso no salió');
    };
    // Lo que se mandó por este pago se lee de notification_logs, NO del mock de la cola: el outbox
    // es de toda la base y cada processBatchPayment lo despacha en segundo plano, así que otro
    // archivo de pruebas que registra un pago en paralelo puede mandar esta confirmación con SU
    // ChargesService y SU mock (pasaba en CI: este mock quedaba vacío). Quien la mande, la fila
    // con el teléfono y el texto queda aquí, una por destinatario.
    const sentFor = async (voucherId: string) => rowsOf<{ phone: string; message: string; category: string; user_id: string }>(await db.query(
        `SELECT phone, message, category, user_id FROM notification_logs WHERE receipt_key LIKE $1 ORDER BY created_at`,
        [`voucher:${voucherId}:%`],
    ));

    beforeAll(async () => {
        await db.onModuleInit();
        const name = `aviso-manual-${randomUUID().slice(0, 8)}`;
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2026, $2) RETURNING id`,
            [name, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'none' } })],
        ))[0].id;
        ana = await user('Ana', '0991110001');
        beto = await user('Beto', '0991110002');
        await db.query(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [groupId, ana]);
        await db.query(`INSERT INTO group_members (group_id, user_id, status) VALUES ($1, $2, 'suspended')`, [groupId, beto]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('sin "Avisar al socio" un pago a mano no avisa a nadie, como antes', async () => {
        const fee = await charge(ana, 'fee', 20, '2026-01');
        const { voucherId } = await charges.processBatchPayment({ charges: [{ id: fee, amount: 20 }], notes: '', paidAt: '2026-01-10T15:00:00Z', groupId });
        expect((await outbox()).some((r) => r.voucher_id === voucherId)).toBe(false);
    });

    it('a un suspendido le dice lo que pagó y TODO lo que le falta, aun lo de meses futuros', async () => {
        const october = await charge(beto, 'loan_capital', 100, '2026-10');
        await charge(beto, 'loan_capital', 40, '2026-11');
        await charge(beto, 'loan_capital', 30, '2099-01'); // posterior al mes actual: igual cuenta
        const { voucherId } = await charges.processBatchPayment({
            charges: [{ id: october, amount: 50 }], notes: '', paidAt: new Date().toISOString(), groupId, notifyMember: true,
        });
        expect((await outbox()).find((r) => r.voucher_id === voucherId)?.intake_id).toBeNull();
        await waitSent(voucherId);
        const sent = await sentFor(voucherId);
        expect(sent.map(({ phone, category, user_id }) => ({ phone, category, user_id })))
            .toEqual([{ phone: '0991110002', category: 'receipt_status', user_id: beto }]);
        expect(sent[0].message).toContain('Registramos un pago de *$50.00*.');
        expect(sent[0].message).toContain('*Todavía te falta pagar $120.00 en total.*');
    });

    it('a un socio activo le dice lo que queda hasta este mes, y repetir el envío no duplica', async () => {
        await charge(ana, 'fee', 20, '2099-02'); // futura: no se le cobra todavía
        const feb = await charge(ana, 'fee', 20, '2026-02');
        await charge(ana, 'fee', 20, '2026-03');
        const { voucherId } = await charges.processBatchPayment({
            charges: [{ id: feb, amount: 20 }], notes: '', paidAt: '2026-02-10T15:00:00Z', groupId, notifyMember: true,
        });
        await waitSent(voucherId);
        const [sent] = await sentFor(voucherId);
        expect(sent).toMatchObject({ phone: '0991110001', user_id: ana });
        expect(sent.message).toContain('*Todavía te queda por pagar hasta este mes: $20.00.*');
        await charges.notifyReceiptStatus(null, groupId, voucherId);
        expect(await sentFor(voucherId)).toHaveLength(1);
    });
});
