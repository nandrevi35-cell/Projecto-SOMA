import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { AllocationService } from '../src/charges/allocation.service';
import { GroupsService } from '../src/groups/groups.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import { ExtraSavingsService } from '../src/capital/extra-savings.service';
import { AutoApplyService } from '../src/receipts/auto-apply.service';
import { rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';

// Fase 2 del ahorro extra (docs/ahorro-extra.md §4.4): el comprobante de WhatsApp con
// "ahorro extra" se registra solo como depósito, o queda para revisión; y el botón "Pasar a
// ahorro extra" de Revisar Pagos resuelve el comprobante. Contra Postgres real.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Ahorro extra por WhatsApp contra PostgreSQL real', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const capital = new CapitalBooksService(db);
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService, capital);
    const extraSavings = new ExtraSavingsService(db, charges, capital, queue);
    const groups = new GroupsService(db, {} as unknown as TimeService, charges);
    const autoApply = new AutoApplyService(db, new AllocationService(db), charges, groups, queue, extraSavings);
    const ACCOUNT = '2200112233';
    let groupId: string;

    const integrity = async () => rowsOf<{ rule: string }>(await db.query(LEDGER_INTEGRITY_SQL));
    const member = async (name: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ($1, 'Prueba', $2, $3, 'x', true) RETURNING id`,
            [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, id]);
        return id;
    };
    const intake = async (caption = 'ahorro extra') => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO whatsapp_receipt_intakes (message_id, phone, caption, image_path, received_at)
         VALUES ($1, '593999000111', $2, '/tmp/x.jpg', '2027-03-20T15:00:00Z') RETURNING id`,
        [randomUUID(), caption],
    ))[0].id;
    const request = (intakeId: string, userId: string, transactionId: string, amount = 50) => ({
        intakeId, userId, groupId, amount, transactionId, bankName: 'Banco Pichincha',
        destinationAccount: ACCOUNT, receiptDate: '2027-03-20', receivedAt: '2027-03-20T15:00:00Z',
    });

    beforeAll(async () => {
        await db.onModuleInit();
        const suffix = randomUUID().slice(0, 8);
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2027, $2) RETURNING id`,
            [`whatsapp-${suffix}`, JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'none' },
                receipts: { destinationAccount: ACCOUNT },
                extraSavings: { enabled: true, minDeposit: 20, lastDepositMonth: 11 },
            })],
        ))[0].id;
        await db.query('INSERT INTO auto_payment_config (group_id, enabled, daily_cap) VALUES ($1, true, 30)', [groupId]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('se registra solo: depósito pagado, comprobante resuelto y libro en cero', async () => {
        const ana = await member('Ana');
        const intakeId = await intake();
        const outcome = await autoApply.tryApplyExtraSavings(request(intakeId, ana, `WA-${randomUUID()}`));
        expect(outcome).toMatchObject({ applied: true });
        const voucherId = (outcome as { voucherId: string }).voucherId;
        const [voucher] = rowsOf<{ source: string; amount: number }>(await db.query('SELECT source, amount::float AS amount FROM vouchers WHERE id = $1', [voucherId]));
        expect(voucher).toEqual({ source: 'auto_applied', amount: 50 });
        const [resolved] = rowsOf<{ voucher_id: string }>(await db.query('SELECT voucher_id FROM whatsapp_receipt_intakes WHERE id = $1', [intakeId]));
        expect(resolved.voucher_id).toBe(voucherId);
        const [charge] = rowsOf<{ type: string; status: string; paid: number }>(await db.query(
            `SELECT type, status, paid_amount::float AS paid FROM charges WHERE group_id = $1 AND user_id = $2`, [groupId, ana],
        ));
        expect(charge).toEqual({ type: 'extra_savings', status: 'paid', paid: 50 });
        expect(await integrity()).toEqual([]);
    });

    it('el mismo comprobante reenviado se descarta como duplicado', async () => {
        const beto = await member('Beto');
        const tx = `WA-${randomUUID()}`;
        expect(await autoApply.tryApplyExtraSavings(request(await intake(), beto, tx))).toMatchObject({ applied: true });
        const second = await intake();
        expect(await autoApply.tryApplyExtraSavings(request(second, beto, tx))).toEqual({ applied: false, reason: 'duplicate_receipt' });
        const [row] = rowsOf<{ dismissed_by: string | null }>(await db.query('SELECT dismissed_by FROM whatsapp_receipt_intakes WHERE id = $1', [second]));
        expect(row.dismissed_by).toBe('auto');
        expect(await integrity()).toEqual([]);
    });

    it('con cargos vencidos no se registra: queda para revisión', async () => {
        const carla = await member('Carla');
        await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
             VALUES ($1, $2, 'fee', 20, '2026-01-16T04:59:59Z', '2027-01', 'pending')`,
            [groupId, carla],
        );
        const intakeId = await intake();
        expect(await autoApply.tryApplyExtraSavings(request(intakeId, carla, `WA-${randomUUID()}`))).toEqual({ applied: false, reason: 'extra_savings_has_overdue' });
        const extra = await db.query(`SELECT 1 FROM charges WHERE user_id = $1 AND type = 'extra_savings'`, [carla]);
        expect(extra.rows).toEqual([]);
    });

    it('bajo el mínimo no se registra: queda para revisión sin escribir nada', async () => {
        const diego = await member('Diego');
        expect(await autoApply.tryApplyExtraSavings(request(await intake(), diego, `WA-${randomUUID()}`, 10)))
            .toEqual({ applied: false, reason: 'extra_savings_not_accepted' });
        expect((await db.query(`SELECT 1 FROM vouchers v JOIN voucher_allocations va ON va.voucher_id = v.id JOIN charges c ON c.id = va.charge_id WHERE c.user_id = $1`, [diego])).rows).toEqual([]);
    });

    it('"Pasar a ahorro extra" desde Revisar Pagos resuelve el comprobante y encola la confirmación', async () => {
        const eva = await member('Eva');
        const intakeId = await intake('pago');
        const { voucherId } = await extraSavings.registerDeposit(groupId, {
            userId: eva, amount: 80, paidAt: '2027-03-21T15:00:00Z', transactionId: `WA-${randomUUID()}`, bankName: 'Banco Pichincha', intakeId,
        });
        const [resolved] = rowsOf<{ voucher_id: string }>(await db.query('SELECT voucher_id FROM whatsapp_receipt_intakes WHERE id = $1', [intakeId]));
        expect(resolved.voucher_id).toBe(voucherId);
        const outbox = await db.query('SELECT 1 FROM receipt_notification_outbox WHERE voucher_id = $1', [voucherId]);
        expect(outbox.rows).toHaveLength(1);
        // Un comprobante ya resuelto no se puede volver a pasar.
        await expect(extraSavings.registerDeposit(groupId, { userId: eva, amount: 80, paidAt: '2027-03-21T15:00:00Z', intakeId }))
            .rejects.toThrow(/ya fue resuelto/);
        expect(await integrity()).toEqual([]);
    });
});
