import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { rowsOf } from '../src/capital/group-cash';
import { ChargesService } from '../src/charges/charges.service';
import { GroupChatService } from '../src/notifications/group-chat.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

// Mensajes al chat del grupo de WhatsApp (docs/mensajes-al-grupo.md) contra el esquema real.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('mensajes al grupo de WhatsApp (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn<Promise<boolean>, [string, string, ...unknown[]]>().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const service = new GroupChatService(db, queue);
    const tag = randomUUID().slice(0, 8);
    const jid = `1203630${String(Math.floor(1e10 + Math.random() * 9e10))}@g.us`;
    const adminPhone = `096${String(Math.floor(1e6 + Math.random() * 9e6))}`;
    let groupId: string;
    let ana: string;
    let luis: string;

    const sentTo = (to: string) => (enqueue.mock.calls as unknown[][]).filter((c) => c[0] === to).map((c) => String(c[1]));
    const user = async (first: string, last: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
         VALUES ($1, $2, $3, $4, 'x', true, $5) RETURNING id`,
        [first, last, String(Math.floor(1e9 + Math.random() * 9e9)), `${first}-${tag}@test.local`, `09${String(Math.floor(1e7 + Math.random() * 9e7))}`],
    ))[0].id;
    const charge = async (userId: string, type: string, amount: number, period: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status) VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
        [groupId, userId, type, amount, `${period}-13T04:59:59.999Z`, period],
    ))[0].id;
    const setConfig = (value: object) => db.query(
        `UPDATE savings_groups SET modules_config = modules_config || jsonb_build_object('groupChat', $2::jsonb) WHERE id = $1`,
        [groupId, JSON.stringify(value)]);

    beforeAll(async () => {
        await db.onModuleInit();
        process.env.ADMIN_WHATSAPP_PHONE = adminPhone;
        groupId = rowsOf<{ id: string }>(await db.query(
            // Sin bolsas de capital: un préstamo sin financiamiento rompería el chequeo global del libro
            // (LEDGER_INTEGRITY_SQL) que usan otras pruebas que corren en paralelo.
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config, whatsapp_chat_jid, capital_books) VALUES ($1, $1, 2031, $2, $3, false) RETURNING id`,
            [`grupo-chat-${tag}`, JSON.stringify({ fees: { enabled: true, amount: 150, paymentDayOfMonth: 12 } }), jid],
        ))[0].id;
        ana = await user('Ana', 'Pérez');
        luis = await user('Luis', 'Mora');
        for (const id of [ana, luis]) await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, id]);
        // Ana paga a tiempo su cuota y su gestión (la gestión no entra en lo recaudado); Luis no paga.
        const anaFee = await charge(ana, 'fee', 150, '2031-01');
        const anaAdmin = await charge(ana, 'adminFee', 0.5, '2031-01');
        await charge(luis, 'fee', 150, '2031-01');
        await charges.processBatchPayment({ charges: [{ id: anaFee, amount: 150 }, { id: anaAdmin, amount: 0.5 }], notes: '', paidAt: '2031-01-10T17:00:00Z', groupId });
        await db.query(`INSERT INTO loans (group_id, user_id, amount, rules_config, created_at) VALUES ($1, $2, 100, '{}', '2031-01-05 15:00:00')`, [groupId, ana]);
        await setConfig({ enabled: true, test: false, since: '2031-01-01T00:00:00.000Z' });
    });
    afterAll(async () => { await db.getPool().end(); });

    it('el 13 avisa el préstamo nuevo y manda el resumen con lo recaudado, lo disponible y quién no pagó', async () => {
        await service.runAll(new Date('2031-01-13T15:00:00Z'));
        const messages = sentTo(jid);
        expect(messages).toHaveLength(2);
        const [loanText, summary] = messages;
        expect(loanText).toContain('Se entregó un préstamo de *$100.00* a *Pérez - Ana*');
        expect(loanText).toContain('Disponible en la caja ahora: $50.00');
        expect(summary).toContain('Resumen de enero');
        expect(summary).toContain('Recaudado: $150.00');
        expect(summary).not.toContain('$0.50');
        expect(summary).toContain('*Pérez - Ana*: $100.00');
        expect(summary).toContain('Disponible en la caja: $50.00');
        expect(summary).toContain('*Mora - Luis*: 1 mes con atraso');
        expect(summary).not.toMatch(/Pérez - Ana\*: 1 mes/);
    });

    it('antes de las 9:30 solo salen los avisos de préstamos, y repetir la corrida no duplica', async () => {
        enqueue.mockClear();
        await service.runAll(new Date('2031-01-14T15:00:00Z'));
        await service.runAll(new Date('2031-01-14T13:00:00Z'));
        expect(enqueue).not.toHaveBeenCalled();
    });

    it('el día 1 saluda al grupo sin decir que se avisó a cada uno si no salió ningún recordatorio', async () => {
        await service.runAll(new Date('2031-02-01T13:00:00Z'));
        expect(sentTo(jid)).toHaveLength(0);
        await service.runAll(new Date('2031-02-01T15:00:00Z'));
        const [text] = sentTo(jid);
        expect(text).toContain('Inicio de febrero');
        expect(text).toContain('*12 de febrero*');
        expect(text).not.toContain('ya recibió por privado');
    });

    it('en prueba le llega al administrador, con su marca, y no al grupo', async () => {
        enqueue.mockClear();
        await setConfig({ enabled: true, test: true, since: '2031-01-01T00:00:00.000Z' });
        await service.runAll(new Date('2031-02-02T15:00:00Z'));
        expect(sentTo(jid)).toHaveLength(0);
        const admin = sentTo(adminPhone);
        expect(admin.length).toBeGreaterThanOrEqual(2);
        expect(admin.every((t) => t.startsWith('🧪 *Prueba'))).toBe(true);
        expect(admin.some((t) => t.includes('Inicio de febrero'))).toBe(true);
    });

    it('la tarjeta muestra el estado y los mensajes con los datos del grupo', async () => {
        const status = await service.getStatus(groupId, new Date('2031-01-20T15:00:00Z'));
        expect(status.enabled).toBe(true);
        expect(status.test).toBe(true);
        expect(status.linked).toBe(true);
        expect(status.payDay).toBe(12);
        expect(status.nextSummary).toBe('2031-02-13');
        expect(status.previews.summary).toContain('Resumen de enero');
        expect(status.previews.loans).toContain('Pérez - Ana');
    });

    it('no se puede pasar a real sin un grupo de WhatsApp vinculado', async () => {
        await db.query('UPDATE savings_groups SET whatsapp_chat_jid = NULL WHERE id = $1', [groupId]);
        await expect(service.setConfig(groupId, { enabled: true, test: false })).rejects.toThrow('vincula el grupo');
        // Igual que antes: conserva desde cuándo se avisa. Apagar y volver a encender lo renueva.
        expect((await service.setConfig(groupId, { enabled: true, test: true })).since).toBe('2031-01-01T00:00:00.000Z');
        await service.setConfig(groupId, { enabled: false, test: true });
        const saved = await service.setConfig(groupId, { enabled: true, test: true });
        expect(saved.since).not.toBe('2031-01-01T00:00:00.000Z');
    });
});
