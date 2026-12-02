import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { FailedMonthsService } from '../src/charges/failed-months.service';
import { rowsOf } from '../src/capital/group-cash';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

// Meses fallados (docs/meses-fallados.md) contra el esquema real: la migración pone el límite por
// año, un pago tardío o un impago vencido cuentan, varios atrasos del mismo mes son un fallo, y el
// aviso diario no se repite nunca (receipt_key) ni suspende a nadie.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Meses fallados (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const service = new FailedMonthsService(db, queue);
    let groupId: string;
    let ana: string;
    const due = (period: string) => `${period}-16T04:59:59.999Z`;

    const charge = async (type: string, amount: number, period: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
        [groupId, ana, type, amount, due(period), period],
    ))[0].id;
    const pay = (id: string, amount: number, paidAt: string) =>
        charges.processBatchPayment({ charges: [{ id, amount }], notes: '', paidAt, groupId });

    beforeAll(async () => {
        await db.onModuleInit();
        const name = `fallos-${randomUUID().slice(0, 8)}`;
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2027, $2) RETURNING id`,
            [name, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'none' } })],
        ))[0].id;
        ana = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
             VALUES ('Ana', 'Prueba', $1, $2, 'x', true, '0991234567') RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `ana-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ana]);
        // Enero a tiempo; febrero pagado tarde; marzo cuota a tiempo pero préstamo impago.
        await pay(await charge('fee', 20, '2027-01'), 20, '2027-01-10T15:00:00Z');
        await pay(await charge('fee', 20, '2027-02'), 20, '2027-02-18T15:00:00Z');
        await pay(await charge('fee', 20, '2027-03'), 20, '2027-03-15T15:00:00Z');
        await charge('loan_capital', 50, '2027-03');
        await charge('loan_interest', 5, '2027-03');
        await charge('fee', 20, '2027-04'); // todavía no vence el 20 de marzo
    });
    afterAll(async () => { await db.getPool().end(); });

    it('la migración pone 3 a los grupos 2027 y 0 a los anteriores', async () => {
        expect(rowsOf<{ failed_months_limit: number }>(await db.query('SELECT failed_months_limit FROM savings_groups WHERE id = $1', [groupId]))[0].failed_months_limit).toBe(3);
        const old = rowsOf<{ failed_months_limit: number }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year) VALUES ($1, $1, 2026) RETURNING failed_months_limit`, [`viejo-${randomUUID().slice(0, 8)}`],
        ))[0];
        expect(old.failed_months_limit).toBe(0);
    });

    it('cuenta febrero (pagado tarde) y marzo (préstamo impago) como dos meses', async () => {
        const result = await service.getGroupFailures(groupId, new Date('2027-03-20T15:00:00Z'));
        const mine = result.members.find((m) => m.userId === ana)!;
        expect(result.limit).toBe(3);
        expect(mine.months.map((m) => m.period)).toEqual(['2027-02', '2027-03']);
        expect(mine.months[1].items.map((i) => i.type)).toEqual(['loan_capital', 'loan_interest']);
        expect(mine).toMatchObject({ count: 2, toSuspend: false, lastWarning: true });
    });

    it('avisa una sola vez por mes y no suspende a nadie', async () => {
        const now = new Date('2027-03-20T15:00:00Z');
        // Febrero venció hace más de 31 días: cuenta, pero no se avisa tarde. Marzo sí.
        const first = await service.notifyGroup(groupId, now);
        expect(first).toEqual({ memberMessages: 1, adminMessages: 0 });
        expect(await service.notifyGroup(groupId, now)).toEqual({ memberMessages: 0, adminMessages: 0 });
        expect(enqueue).toHaveBeenCalledTimes(1);
        expect(String((enqueue.mock.calls as unknown[][])[0][1])).toContain('Llevas *2 de 3*');
        const status = rowsOf<{ status: string }>(await db.query('SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, ana]))[0].status;
        expect(status).toBe('active');
    });

    it('al llegar al límite queda para suspender y la administración recibe un solo aviso', async () => {
        process.env.ADMIN_WHATSAPP_PHONE = '0990000000';
        const now = new Date('2027-04-20T15:00:00Z'); // abril vencido e impago: tercer mes
        const result = await service.notifyGroup(groupId, now);
        expect(result).toEqual({ memberMessages: 1, adminMessages: 1 });
        expect(await service.notifyGroup(groupId, now)).toEqual({ memberMessages: 0, adminMessages: 0 });
        expect((await service.getMine(ana, groupId, now))).toMatchObject({ count: 3, limit: 3, toSuspend: true });
        delete process.env.ADMIN_WHATSAPP_PHONE;
    });

    it('el límite se cambia con historial y 0 apaga el control', async () => {
        await expect(service.setLimit(groupId, 13, 'admin')).rejects.toThrow('entre 0 y 12');
        await service.setLimit(groupId, 0, 'admin');
        const history = rowsOf<{ applied_config: { failedMonthsLimit: number } }>(await db.query(
            `SELECT applied_config FROM group_configuration_history WHERE group_id = $1 AND section = 'failed_months_limit' ORDER BY changed_at DESC LIMIT 1`, [groupId],
        ));
        expect(history[0].applied_config.failedMonthsLimit).toBe(0);
        expect((await service.getMine(ana, groupId, new Date('2027-04-20T15:00:00Z'))).toSuspend).toBe(false);
        expect(await service.notifyGroup(groupId, new Date('2027-05-20T15:00:00Z'))).toEqual({ memberMessages: 0, adminMessages: 0 });
    });
});
