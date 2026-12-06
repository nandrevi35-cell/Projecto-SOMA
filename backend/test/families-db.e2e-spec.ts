import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesSuspensionService } from '../src/charges/charges-suspension.service';
import { ChargesService } from '../src/charges/charges.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import { FamiliesService } from '../src/families/families.service';
import { PhoneResolutionService } from '../src/receipts/phone-resolution.service';
import { rowsOf } from '../src/capital/group-cash';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';

// Familias, avisos y avales (docs/familias-y-avales.md).
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('familias y avales (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn<Promise<boolean>, [string, string, ...unknown[]]>().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const suspension = new ChargesSuspensionService(db);
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const families = new FamiliesService(db, queue, suspension);
    const phones = new PhoneResolutionService(db);
    const tag = randomUUID().slice(0, 8);
    let oldGroup: string;
    let group: string;
    let slug: string;
    let marta: string; // veterana, adulta: puede avalar
    let pablo: string; // nuevo, avalado por Marta
    let lucia: string; // hija de Marta, menor
    const phone = () => `09${String(Math.floor(1e7 + Math.random() * 9e7))}`;
    const martaPhone = phone();

    const user = async (name: string, birth: string, tel: string | null) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono, fecha_nacimiento)
         VALUES ($1, 'Familia', $2, $3, 'x', true, $4, $5) RETURNING id`,
        [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name}-${tag}@test.local`, tel, birth],
    ))[0].id;
    const newGroup = async (name: string, year: number) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO savings_groups (name, slug, cycle_year, modules_config, capital_books) VALUES ($1, $1, $2, '{}', false) RETURNING id`,
        [name, year],
    ))[0].id;
    // Las cuotas pagadas se pagan por el flujo real (comprobante + asignación): el chequeo de
    // integridad del libro corre sobre toda la base y lo comparten las demás suites.
    const charge = async (userId: string, type: string, amount: number, status: 'paid' | 'pending', period: string) => {
        const [row] = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, paid_amount, due_date, period, status)
             VALUES ($1, $2, $3, $4, 0, $5, $6, 'pending') RETURNING id`,
            [group, userId, type, amount, `${period}-28T04:59:59.999Z`, period],
        ));
        if (status === 'paid') {
            await charges.processBatchPayment({ charges: [{ id: row.id, amount }], notes: '', paidAt: `${period}-10T15:00:00.000Z`, groupId: group });
        }
    };

    beforeAll(async () => {
        await db.onModuleInit();
        oldGroup = await newGroup(`fam-old-${tag}`, 2025);
        slug = `fam-${tag}`;
        group = await newGroup(slug, 2026);
        marta = await user('Marta', '1980-05-01', martaPhone);
        pablo = await user('Pablo', '1995-02-02', phone());
        lucia = await user('Lucia', '2014-07-07', null);
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [oldGroup, marta]);
        for (const id of [marta, pablo, lucia]) await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [group, id]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('guarda un parentesco por par y lo corrige al volver a guardarlo', async () => {
        await families.saveRelationship({ personId: lucia, relativeId: marta, role: 'hijo', inverseRole: 'madre' }, 'admin');
        await families.saveRelationship({ personId: marta, relativeId: lucia, role: 'madre', inverseRole: 'hija' }, 'admin');
        const rows = rowsOf<{ a_role: string; b_role: string }>(await db.query(
            'SELECT a_role, b_role FROM family_relationships WHERE user_a = $1 OR user_b = $1', [lucia]));
        expect(rows).toEqual([{ a_role: 'madre', b_role: 'hija' }]);
        const { families: list } = await families.listFamilies();
        expect(list.find((f) => f.memberIds.includes(lucia))?.memberIds.sort()).toEqual([lucia, marta].sort());
    });

    it('guarda varios parentescos juntos, o ninguno si uno no es válido', async () => {
        const before = rowsOf(await db.query('SELECT 1 FROM family_relationships WHERE user_a = $1 OR user_b = $1', [pablo])).length;
        await expect(families.saveRelationships([
            { personId: marta, relativeId: pablo, role: 'tía', inverseRole: 'sobrino' },
            { personId: lucia, relativeId: pablo, role: 'madre', inverseRole: 'tía' },
        ], 'admin')).rejects.toThrow('no forman un parentesco');
        expect(rowsOf(await db.query('SELECT 1 FROM family_relationships WHERE user_a = $1 OR user_b = $1', [pablo]))).toHaveLength(before);
        const saved = await families.saveRelationships([
            { personId: marta, relativeId: pablo, role: 'tía', inverseRole: 'sobrino' },
            { personId: lucia, relativeId: pablo, role: 'prima', inverseRole: 'primo' },
        ], 'admin');
        expect(saved.map((r) => r.kind)).toEqual(['uncle', 'cousin']);
        await db.query('DELETE FROM family_relationships WHERE user_a = $1 OR user_b = $1', [pablo]);
    });

    it('en el grupo sugiere mandar los avisos de la hija a la madre y sabe quién puede avalar', async () => {
        const view = await families.getGroupResponsibilities(slug);
        expect(view.suggestions).toEqual([{ userId: lucia, headId: marta, role: 'madre', reason: 'no tiene WhatsApp propio' }]);
        const byId = new Map(view.members.map((m) => [m.id, m]));
        expect(byId.get(marta)?.canGuarantee.eligible).toBe(true);
        expect(byId.get(pablo)?.isNew).toBe(true);
        expect(byId.get(pablo)?.canGuarantee.reasons).toContain('Es su primer ciclo');
        expect(byId.get(lucia)?.relatives).toEqual([expect.objectContaining({ userId: marta, role: 'madre' })]);
    });

    it('solo avala quien puede, y el aval recibe un aviso', async () => {
        await expect(families.setGuarantor(slug, marta, pablo, 'admin')).rejects.toThrow('primer ciclo');
        await expect(families.setGuarantor(slug, pablo, pablo, 'admin')).rejects.toThrow('propio aval');
        await expect(db.query('UPDATE group_members SET guarantor_id = $1 WHERE group_id = $2 AND user_id = $3', [randomUUID(), group, pablo])).rejects.toThrow();
        enqueue.mockClear();
        await families.setGuarantor(slug, pablo, marta, 'admin');
        for (let i = 0; i < 30 && enqueue.mock.calls.length === 0; i++) await new Promise((r) => setTimeout(r, 50));
        expect(enqueue.mock.calls[0]?.[0]).toBe(martaPhone);
        expect(String(enqueue.mock.calls[0]?.[1])).toContain('aval de *Pablo Familia*');
    });

    it('un comprobante de Marta reconoce a su avalado y a su hija solo como candidatos por mención', async () => {
        const [match] = await phones.findByPhone(`593${martaPhone.slice(1)}`, slug);
        expect(match.userId).toBe(marta);
        expect(match.dependentUserIds.sort()).toEqual([lucia, pablo].sort());
        expect(match.formalDependentUserIds).toEqual([]);
    });

    it('cobrar al aval usa primero el ahorro del avalado y luego el del aval, solo para lo vencido y sin tocar las deudas del aval', async () => {
        await charge(pablo, 'fee', 10, 'paid', '2026-01');
        await charge(pablo, 'fee', 30, 'pending', '2026-02');
        // Una cuota que aún no vence no se cobra: el ahorro del aval no adelanta cuotas futuras.
        await charge(pablo, 'fee', 40, 'pending', '2099-03');
        await charge(marta, 'fee', 50, 'paid', '2026-01');
        await charge(marta, 'fee', 25, 'pending', '2026-02');
        const preview = await families.guarantorCharge(slug, pablo, 'admin', true);
        expect(preview).toMatchObject({ debt: 30, fromMember: 10, fromGuarantor: 20, stillOwed: 0, actionId: null });
        // La vista previa no movió nada.
        expect(rowsOf(await db.query('SELECT 1 FROM internal_transfers WHERE group_id = $1', [group]))).toHaveLength(0);

        enqueue.mockClear();
        const done = await families.guarantorCharge(slug, pablo, 'admin', false);
        expect(done).toMatchObject({ fromMember: 10, fromGuarantor: 20 });
        const debts = rowsOf<{ user_id: string; status: string }>(await db.query(
            `SELECT user_id, status FROM charges WHERE group_id = $1 AND period = '2026-02' ORDER BY user_id`, [group]));
        expect(debts.find((d) => d.user_id === pablo)?.status).toBe('paid');
        expect(debts.find((d) => d.user_id === marta)?.status).toBe('pending');
        const [future] = rowsOf<{ status: string }>(await db.query(
            `SELECT status FROM charges WHERE group_id = $1 AND user_id = $2 AND period = '2099-03'`, [group, pablo]));
        expect(future.status).toBe('pending');
        expect(rowsOf(await db.query(LEDGER_INTEGRITY_SQL))).toEqual([]);
        for (let i = 0; i < 30 && enqueue.mock.calls.length === 0; i++) await new Promise((r) => setTimeout(r, 50));
        expect(String(enqueue.mock.calls[0]?.[1])).toContain('$20.00');

        // Se deshace como cualquier cruce de ahorro de Suspensión.
        await suspension.undoMemberAction(done.actionId!, 'admin');
        expect(rowsOf(await db.query('SELECT 1 FROM internal_transfers WHERE group_id = $1', [group]))).toHaveLength(0);
    });

    it('si el aval sale del grupo, su avalado queda sin aval', async () => {
        const other = await user('Otro', '1990-01-01', phone());
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [oldGroup, other]);
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [group, other]);
        await families.setGuarantor(slug, lucia, other, 'admin');
        await db.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [group, other]);
        const [row] = rowsOf<{ guarantor_id: string | null }>(await db.query(
            'SELECT guarantor_id FROM group_members WHERE group_id = $1 AND user_id = $2', [group, lucia]));
        expect(row.guarantor_id).toBeNull();
    });
});
