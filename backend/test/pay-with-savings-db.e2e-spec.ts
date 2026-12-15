import { ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesReportsService } from '../src/charges/charges-reports.service';
import { ChargesSuspensionService } from '../src/charges/charges-suspension.service';
import { AnnualCloseoutService } from '../src/charges/annual-closeout.service';
import { loadGroupCash, rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

// «Pagar con ahorro» desde el panel de pago (docs/pagar-con-ahorro.md), contra Postgres real:
// valores pendientes de un socio pagados con el ahorro de cuota de él mismo o de otra persona,
// solo desde diciembre. No entra efectivo a la caja; el cierre le devuelve menos a quien paga.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Pagar con ahorro (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const reports = new ChargesReportsService(db);
    const closeout = new AnnualCloseoutService(db, reports, queue);
    const suspension = new ChargesSuspensionService(db);
    const DEC15 = new Date('2026-12-15T15:00:00Z');
    let groupId: string;
    let jona: string;
    let otro: string;
    let capital: string;
    let interes: string;
    let otroActionId: string;

    const member = async (name: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ($1, 'Prueba', $2, $3, 'x', true) RETURNING id`,
            [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, id]);
        return id;
    };
    const paidFee = async (userId: string, month: number) => {
        const period = `2026-${String(month).padStart(2, '0')}`;
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
             VALUES ($1, $2, 'fee', 20, $3, $4, 'pending', 0) RETURNING id`,
            [groupId, userId, new Date(`${period}-16T04:59:59Z`), period],
        ))[0].id;
        await charges.processBatchPayment({ charges: [{ id, amount: 20 }], notes: '', paidAt: `${period}-10T15:00:00Z`, groupId });
    };
    // Vencen muy lejos: la prueba no depende del día en que corre (sin multas).
    const pending = async (userId: string, type: string, amount: number) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
         VALUES ($1, $2, $3, $4, '2030-12-16T04:59:59Z', '2026-12', 'pending', 0) RETURNING id`,
        [groupId, userId, type, amount],
    ))[0].id;
    const charge = async (id: string) => rowsOf<{ status: string; paid_amount: string }>(await db.query('SELECT status, paid_amount FROM charges WHERE id = $1', [id]))[0];
    const cash = async () => (await loadGroupCash(db, groupId)).cash;
    const refund = async (userId: string) => (await closeout.getPreview(groupId, 2026)).members.find((m) => m.userId === userId)!.feeRefund;

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`pagar-ahorro-${randomUUID().slice(0, 8)}`, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, skipDecember: true, fineType: 'none' } })],
        ))[0].id;
        jona = await member('Jona');
        otro = await member('Otro');
        for (const month of [1, 2, 3, 4, 5]) await paidFee(jona, month);
        await paidFee(otro, 1);
        capital = await pending(jona, 'loan_capital', 50);
        interes = await pending(jona, 'loan_interest', 5);
        suspension.now = () => DEC15;
    });
    afterAll(async () => { await db.getPool().end(); });

    it('antes de diciembre no se puede', async () => {
        suspension.now = () => new Date('2026-11-20T15:00:00Z');
        await expect(suspension.payWithSavings(groupId, jona, { sourceUserId: jona, chargeIds: [capital] })).rejects.toBeInstanceOf(ConflictException);
        expect(await suspension.payWithSavingsBlocker(groupId)).toContain('diciembre');
        suspension.now = () => DEC15;
        expect(await suspension.payWithSavingsBlocker(groupId)).toBeNull();
    });

    it('la vista previa calcula sin mover nada', async () => {
        const preview = await suspension.payWithSavings(groupId, jona, { sourceUserId: jona, chargeIds: [capital, interes], preview: true });
        expect(preview).toMatchObject({ preview: true, available: 100, debt: 55, applied: 55, actionId: null });
        expect((await charge(capital)).status).toBe('pending');
    });

    it('con el ahorro de otra persona: solo usa el suyo, no entra efectivo y su cierre baja', async () => {
        const cashBefore = await cash();
        const otroBefore = await refund(otro);
        const done = await suspension.payWithSavings(groupId, jona, { sourceUserId: otro, chargeIds: [interes, capital] }, 'admin');
        expect(done).toMatchObject({ available: 20, debt: 55, applied: 20 });
        expect(done.actionId).toBeTruthy();
        otroActionId = done.actionId!;
        // Primero el interés ($5), luego $15 del capital: el orden elegido.
        expect(await charge(interes)).toMatchObject({ status: 'paid' });
        expect(await charge(capital)).toMatchObject({ status: 'partial', paid_amount: '15.00' });
        expect(await cash()).toBe(cashBefore);
        expect(await refund(otro)).toBe(otroBefore - 20);
        // El ahorro de Jona no se tocó.
        expect(await refund(jona)).toBe(100);
        expect(rowsOf(await db.query(LEDGER_INTEGRITY_SQL))).toEqual([]);
    });

    it('con su propio ahorro termina de pagar; deshacer lo devuelve', async () => {
        const done = await suspension.payWithSavings(groupId, jona, { sourceUserId: jona, chargeIds: [capital] }, 'admin');
        expect(done.applied).toBe(35);
        expect(await charge(capital)).toMatchObject({ status: 'paid' });
        expect(await refund(jona)).toBe(65);
        await suspension.undoMemberAction(done.actionId!, "admin");
        expect(await charge(capital)).toMatchObject({ status: 'partial', paid_amount: '15.00' });
        expect(await refund(jona)).toBe(100);
    });

    it('avisa por WhatsApp al socio y a quien puso el ahorro, una sola vez', async () => {
        const phone = () => `09${String(Math.floor(1e7 + Math.random() * 9e7))}`;
        await db.query('UPDATE users SET telefono = $2 WHERE id = $1', [jona, phone()]);
        await db.query('UPDATE users SET telefono = $2 WHERE id = $1', [otro, phone()]);
        const enqueue = jest.fn().mockResolvedValue(true);
        const notifier = new ChargesSuspensionService(db, undefined, { enqueue } as unknown as NotificationQueueService);
        expect(await notifier.notifySavingsPayment(otroActionId)).toEqual({ queued: 2 });
        const texts = (enqueue.mock.calls as unknown[][]).map((call) => String(call[1]));
        expect(texts.some((t) => t.includes('Pago registrado') && t.includes('*$20.00*'))).toBe(true);
        expect(texts.some((t) => t.includes('Se usó tu ahorro') && t.includes('*$20.00*'))).toBe(true);
        // Otra vez: nada nuevo (receipt_key).
        expect(await notifier.notifySavingsPayment(otroActionId)).toEqual({ queued: 0 });
    });

    it('la persona que paga tiene que ser del grupo', async () => {
        await expect(suspension.payWithSavings(groupId, jona, { sourceUserId: randomUUID(), chargeIds: [capital] })).rejects.toBeInstanceOf(NotFoundException);
    });
});
