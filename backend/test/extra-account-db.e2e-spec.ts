import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { GroupsService } from '../src/groups/groups.service';
import { ChargesService } from '../src/charges/charges.service';
import { NotificationAutomationService } from '../src/notifications/notification-automation.service';
import { PhoneResolutionService } from '../src/receipts/phone-resolution.service';
import { AuthService } from '../src/auth/auth.service';
import { rowsOf } from '../src/capital/group-cash';
import { canReadMemberAccount } from '../src/common/member-account';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';

// Cuenta adicional de un socio (docs/cuenta-adicional.md): una cuenta más en el grupo para la
// misma persona, sin registro, sin teléfono ni sesión; sus avisos y comprobantes son del dueño.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Cuenta adicional de un socio (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const groups = new GroupsService(db, {} as unknown as TimeService, charges);
    const automation = new NotificationAutomationService(db, {} as unknown as TimeService, queue);
    const phones = new PhoneResolutionService(db);
    let groupId: string;
    let slug: string;
    let ana: string;
    let luis: string;
    let extraId: string;
    const anaPhone = `099${String(Math.floor(1e6 + Math.random() * 9e6))}`;

    const user = async (first: string, middle: string, phone: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO users (first_name, middle_name, second_name, second_last_name, cedula, email, password, is_active, telefono)
         VALUES ($1, $2, 'Pérez', 'López', $3, $4, 'x', true, $5) RETURNING id`,
        [first, middle, String(Math.floor(1e9 + Math.random() * 9e9)), `${first}-${randomUUID().slice(0, 8)}@test.local`, phone],
    ))[0].id;

    beforeAll(async () => {
        await db.onModuleInit();
        slug = `cuenta-adicional-${randomUUID().slice(0, 8)}`;
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, $2, $3) RETURNING id`,
            [slug, new Date().getFullYear(), JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 28, fineType: 'none' },
                adminFee: { enabled: true, amount: 1, paymentDayOfMonth: 28 },
            })],
        ))[0].id;
        ana = await user('Ana', 'María', anaPhone);
        luis = await user('Luis', null as unknown as string, `098${String(Math.floor(1e6 + Math.random() * 9e6))}`);
        await groups.addMembers(groupId, [ana, luis]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('abre la cuenta con el nombre del dueño, sus avisos solo a él y sin sesión ni registro', async () => {
        const created = await groups.createExtraAccount(slug, ana);
        extraId = created.userId;
        expect(created.fullName).toBe('Pérez López - Cuenta 2 de Ana María');
        const [row] = rowsOf<{ family_head_id: string; notification_mode: string; account_owner_id: string; telefono: string | null; cedula: string }>(await db.query(
            `SELECT gm.family_head_id, gm.notification_mode, u.account_owner_id, u.telefono, u.cedula
             FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = $1 AND gm.user_id = $2`, [groupId, extraId]));
        expect(row).toMatchObject({ family_head_id: ana, notification_mode: 'head_only', account_owner_id: ana, telefono: null });
        expect(row.cedula).not.toMatch(/^\d{10}$/);
        const all = (await AuthService.prototype.getAllUsers.call({ db })) as Array<{ id: string }>;
        expect(all.some((u) => u.id === extraId)).toBe(false);
        // La segunda se numera 3.
        const second = await groups.createExtraAccount(slug, ana);
        expect(second.fullName).toBe('Pérez López - Cuenta 3 de Ana María');
        await groups.removeMember(groupId, second.userId);
        expect(rowsOf(await db.query('SELECT 1 FROM users WHERE id = $1', [second.userId]))).toHaveLength(0);
    });

    it('la base impide cambiarle el dueño o los avisos, y que sea responsable o aval de otro', async () => {
        await expect(db.query('UPDATE group_members SET family_head_id = $3 WHERE group_id = $1 AND user_id = $2', [groupId, extraId, luis])).rejects.toThrow('dueño');
        await expect(db.query(`UPDATE group_members SET notification_mode = 'own' WHERE group_id = $1 AND user_id = $2`, [groupId, extraId])).rejects.toThrow('dueño');
        await expect(groups.setNotificationMode(groupId, extraId, 'both')).rejects.toThrow('dueño');
        await expect(groups.assignFamilyHead(groupId, luis, extraId)).rejects.toThrow('cuenta adicional');
        await expect(db.query('UPDATE group_members SET guarantor_id = $3 WHERE group_id = $1 AND user_id = $2', [groupId, luis, extraId])).rejects.toThrow('aval');
        await expect(groups.createExtraAccount(slug, extraId)).rejects.toThrow('otra cuenta adicional');
    });

    it('sus avisos y comprobantes son del teléfono del dueño', async () => {
        expect(rowsOf<{ phone: string }>(await db.query('SELECT soma_contact_phone($1, $2) AS phone', [groupId, extraId]))[0].phone).toBe(anaPhone);
        const [match] = await phones.findByPhone(anaPhone, slug);
        expect(match.userId).toBe(ana);
        expect(match.formalDependentUserIds).toContain(extraId);
        await groups.generateConfiguredFees(groupId, { memberIds: [extraId], months: [`${new Date().getFullYear()}-01`] });
        const types = rowsOf<{ type: string }>(await db.query('SELECT type FROM charges WHERE group_id = $1 AND user_id = $2 ORDER BY type', [groupId, extraId])).map((r) => r.type);
        expect(types).toEqual(['adminFee', 'fee']);
        const preview = await automation.previewGroup(groupId, [extraId], true);
        expect(JSON.stringify(preview)).not.toContain('"phone":null');
    });

    it('solo su dueño (o el admin) puede leer sus datos', async () => {
        expect(await canReadMemberAccount(db, { sub: ana, role: 'user' }, extraId)).toBe(true);
        expect(await canReadMemberAccount(db, { sub: luis, role: 'user' }, extraId)).toBe(false);
        expect(await canReadMemberAccount(db, { sub: 'admin', role: 'admin' }, extraId)).toBe(true);
        expect(await groups.listOwnExtraAccounts(slug, ana)).toEqual([{ id: extraId, label: 'Cuenta 2', fullName: 'Pérez López - Cuenta 2 de Ana María' }]);
        expect(await groups.listOwnExtraAccounts(slug, luis)).toEqual([]);
    });

    it('no se puede quitar al dueño mientras tenga la cuenta en el grupo; quitarla la borra', async () => {
        await expect(groups.removeMember(groupId, ana)).rejects.toThrow('cuenta adicional');
        await groups.removeMember(groupId, extraId);
        expect(rowsOf(await db.query('SELECT 1 FROM users WHERE id = $1', [extraId]))).toHaveLength(0);
    });

    it('se le puede poner nombre al abrirla y cambiarlo después; dos cuentas del mismo dueño no se llaman igual', async () => {
        // Las anteriores se quitaron: esta vuelve a ser la primera cuenta adicional de Ana.
        const first = await groups.createExtraAccount(slug, ana);
        expect(first.fullName).toBe('Pérez López - Cuenta 2 de Ana María');
        const named = await groups.createExtraAccount(slug, ana, 'Mateo');
        expect(named.fullName).toBe('Pérez López - Cuenta Mateo de Ana María');
        await expect(groups.createExtraAccount(slug, ana, 'mateo')).rejects.toThrow('Ya tiene una cuenta llamada');

        const renamed = await groups.renameExtraAccount(slug, first.userId, 'Navidad');
        expect(renamed.fullName).toBe('Pérez López - Cuenta Navidad de Ana María');
        await expect(groups.renameExtraAccount(slug, first.userId, 'Mateo')).rejects.toThrow('Ya tiene una cuenta llamada');
        // Vacío: vuelve a su número por orden de creación (la primera es la 2).
        expect((await groups.renameExtraAccount(slug, first.userId, '')).label).toBe('Cuenta 2');
        // Un socio normal no se renombra por aquí.
        await expect(groups.renameExtraAccount(slug, luis, 'X')).rejects.toThrow('No es una cuenta adicional');
    });
});

