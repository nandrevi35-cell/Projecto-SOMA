import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { GroupsService } from '../src/groups/groups.service';
import { ChargesService } from '../src/charges/charges.service';
import { NotificationAutomationService } from '../src/notifications/notification-automation.service';
import { PhoneResolutionService } from '../src/receipts/phone-resolution.service';
import { AuthService } from '../src/auth/auth.service';
import { rowsOf } from '../src/capital/group-cash';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';

// SOMA como socio ahorrador (docs/soma-socio.md): una cuenta sin teléfono ni sesión cuyo
// responsable en el grupo (socio o no) recibe sus avisos y paga por ella.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('SOMA como socio ahorrador (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const groups = new GroupsService(db, {} as unknown as TimeService, charges);
    const automation = new NotificationAutomationService(db, {} as unknown as TimeService, queue);
    const phones = new PhoneResolutionService(db);
    let groupId: string;
    let slug: string;
    let somaId: string;
    let rosa: string; // responsable, NO es socia del grupo
    let ana: string; // socia del grupo
    const rosaPhone = `099${String(Math.floor(1e6 + Math.random() * 9e6))}`;

    const user = async (name: string, phone: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
         VALUES ($1, 'Prueba', $2, $3, 'x', true, $4) RETURNING id`,
        [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name}-${randomUUID().slice(0, 8)}@test.local`, phone],
    ))[0].id;
    // Lo enviado por un pago se lee de notification_logs, no del mock: el outbox de confirmaciones es
    // de toda la base y otro archivo de pruebas, en paralelo, puede despacharla con su propio mock.
    const sentFor = async (voucherId: string) => rowsOf<{ phone: string; message: string; user_id: string }>(await db.query(
        `SELECT phone, message, user_id FROM notification_logs WHERE receipt_key LIKE $1 ORDER BY created_at`, [`voucher:${voucherId}:%`]));
    const outboxDone = async (voucherId: string) => !!rowsOf<{ completed_at: string | null }>(await db.query(
        'SELECT completed_at FROM receipt_notification_outbox WHERE voucher_id = $1', [voucherId]))[0]?.completed_at;

    beforeAll(async () => {
        await db.onModuleInit();
        somaId = rowsOf<{ id: string }>(await db.query('SELECT id FROM users WHERE is_soma'))[0].id;
        slug = `soma-socio-${randomUUID().slice(0, 8)}`;
        const period = new Date().toISOString().slice(0, 7);
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, $2, $3) RETURNING id`,
            [slug, Number(period.slice(0, 4)), JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 28, fineType: 'none' },
                adminFee: { enabled: true, amount: 1, paymentDayOfMonth: 28 },
                agasajo: { enabled: true, amount: 5, months: 1, paymentDayOfMonth: 28 },
            })],
        ))[0].id;
        rosa = await user('Rosa', rosaPhone);
        ana = await user('Ana', `098${String(Math.floor(1e6 + Math.random() * 9e6))}`);
        await groups.addMembers(groupId, [ana]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('SOMA no entra sin responsable, no inicia sesión y no aparece entre las personas registradas', async () => {
        await expect(db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, somaId])).rejects.toThrow('responsable');
        await expect(groups.setSomaMember(groupId, somaId)).rejects.toThrow('propio responsable');
        const all = (await AuthService.prototype.getAllUsers.call({ db })) as Array<{ id: string }>;
        expect(all.some((u) => u.id === somaId)).toBe(false);
    });

    it('entra con una responsable que no es socia; sus avisos van solo a ella', async () => {
        await groups.setSomaMember(groupId, rosa);
        const [row] = rowsOf<{ family_head_id: string; notification_mode: string }>(await db.query(
            'SELECT family_head_id, notification_mode FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, somaId]));
        expect(row).toEqual({ family_head_id: rosa, notification_mode: 'head_only' });
        await expect(groups.setNotificationMode(groupId, somaId, 'own')).rejects.toThrow('responsable');
        await expect(groups.assignFamilyHead(groupId, ana, somaId)).rejects.toThrow('SOMA no puede ser responsable');
    });

    it('genera cuota y agasajo para SOMA, pero no gestión', async () => {
        await groups.generateConfiguredFees(groupId, { memberIds: [somaId, ana], months: [`${new Date().getFullYear()}-01`] });
        const types = (id: string) => db.query('SELECT type FROM charges WHERE group_id = $1 AND user_id = $2 ORDER BY type', [groupId, id])
            .then((r) => rowsOf<{ type: string }>(r).map((c) => c.type));
        expect(await types(somaId)).toEqual(['agasajo', 'fee']);
        expect(await types(ana)).toEqual(['adminFee', 'agasajo', 'fee']);
    });

    it('el aviso de valores pendientes de SOMA le llega a la responsable, saludándola a ella', async () => {
        const period = new Date().toISOString().slice(0, 7);
        await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status) VALUES ($1, $2, 'fee', 20, $3, $4, 'pending')`,
            [groupId, somaId, `${period}-28T04:59:59.999Z`, period]);
        const preview = await automation.previewGroup(groupId, [somaId], true);
        expect(preview).toHaveLength(1);
        expect(preview[0].phone).toBe(rosaPhone);
        expect(preview[0].message).toContain('Rosa');
        expect(preview[0].message).toContain('Hola, Rosa. Te escribimos como responsable de SOMA');
        expect(preview[0].message).toContain('Esto es lo que tiene por pagar *SOMA*:');
    });

    it('un comprobante desde el WhatsApp de la responsable se reconoce como pago de SOMA', async () => {
        const matches = await phones.findByPhone(`593${rosaPhone.slice(1)}`, slug);
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({ userId: somaId, groupId, dependents: [] });
    });

    it('un pago a mano de SOMA con "Avisar al socio" le llega a la responsable', async () => {
        const [fee] = rowsOf<{ id: string }>(await db.query(
            `SELECT id FROM charges WHERE group_id = $1 AND user_id = $2 AND type = 'fee' ORDER BY period LIMIT 1`, [groupId, somaId]));
        const { voucherId } = await charges.processBatchPayment({
            charges: [{ id: fee.id, amount: 20 }], notes: '', paidAt: new Date().toISOString(), groupId, notifyMember: true,
        });
        for (let i = 0; i < 50 && !(await outboxDone(voucherId)); i++) {
            await charges.dispatchReceiptNotifications();
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        const sent = await sentFor(voucherId);
        expect(sent.map(({ phone, user_id }) => ({ phone, user_id }))).toEqual([{ phone: rosaPhone, user_id: rosa }]);
        expect(sent[0].message).toContain('Hola, Rosa');
        expect(sent[0].message).toContain('Registramos un pago de *$20.00*');
    });

    it('cambiar de responsable pasa los avisos a la nueva persona', async () => {
        await groups.setSomaMember(groupId, ana);
        expect(rowsOf<{ phone: string }>(await db.query('SELECT soma_contact_phone($1, $2) AS phone', [groupId, somaId]))[0].phone)
            .toBe(rowsOf<{ telefono: string }>(await db.query('SELECT telefono FROM users WHERE id = $1', [ana]))[0].telefono);
        // Ana es socia: SOMA queda como su dependiente al reconocer comprobantes.
        const [match] = await phones.findByPhone(
            rowsOf<{ telefono: string }>(await db.query('SELECT telefono FROM users WHERE id = $1', [ana]))[0].telefono, slug);
        expect(match.userId).toBe(ana);
        expect(match.dependentUserIds).toContain(somaId);
    });
});
