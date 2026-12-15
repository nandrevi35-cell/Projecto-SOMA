import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesSuspensionService } from '../src/charges/charges-suspension.service';
import { GroupsService } from '../src/groups/groups.service';
import { LiquiditySavingsService } from '../src/groups/liquidity-savings.service';
import { rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';

// Borrar el comprobante de una cuota cuyo ahorro YA se usó (pagar con ahorro, egreso pagado con
// ahorro). Antes se borraba igual: la deuda quedaba pagada con un ahorro que ya no existe
// (traspaso_mayor_que_ahorro) o el egreso quedaba pagado con ahorro que el socio no tiene.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Borrar un comprobante cuyo ahorro ya se usó (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const suspension = new ChargesSuspensionService(db);
    const groups = new GroupsService(db, {} as unknown as TimeService, charges);
    const savings = new LiquiditySavingsService(db);
    const DEC15 = new Date('2026-12-15T15:00:00Z');
    let groupId: string;

    const member = async (name: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ($1, 'Prueba', $2, $3, 'x', true) RETURNING id`,
            [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, id]);
        return id;
    };
    /** Cuota de enero pagada con su propio comprobante; devuelve el comprobante. */
    const paidFee = async (userId: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
             VALUES ($1, $2, 'fee', 20, '2026-01-16T04:59:59Z', '2026-01', 'pending', 0) RETURNING id`,
            [groupId, userId],
        ))[0].id;
        await charges.processBatchPayment({ charges: [{ id, amount: 20 }], notes: '', paidAt: '2026-01-10T15:00:00Z', groupId });
        return rowsOf<{ voucher_id: string }>(await db.query('SELECT voucher_id FROM voucher_allocations WHERE charge_id = $1', [id]))[0].voucher_id;
    };
    const integrity = async () => rowsOf(await db.query(LEDGER_INTEGRITY_SQL));
    const voucherExists = async (id: string) => (await db.query('SELECT 1 FROM vouchers WHERE id = $1', [id])).rows.length === 1;

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`borrar-ahorro-${randomUUID().slice(0, 8)}`, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, skipDecember: true, fineType: 'none' } })],
        ))[0].id;
        suspension.now = () => DEC15;
        savings.now = () => DEC15;
    });
    afterAll(async () => { await db.getPool().end(); });

    it('no borra el comprobante de una cuota cuyo ahorro pagó otra deuda', async () => {
        const ana = await member('Ana');
        const voucher = await paidFee(ana);
        const capital = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount)
             VALUES ($1, $2, 'loan_capital', 20, '2030-12-16T04:59:59Z', '2026-12', 'pending', 0) RETURNING id`,
            [groupId, ana],
        ))[0].id;
        await suspension.payWithSavings(groupId, ana, { sourceUserId: ana, chargeIds: [capital] });
        expect(await integrity()).toEqual([]);

        await expect(charges.deleteVoucherById(voucher, 'prueba', 'admin')).rejects.toBeInstanceOf(ConflictException);
        expect(await voucherExists(voucher)).toBe(true);
        expect(await integrity()).toEqual([]);
    });

    it('no borra el comprobante de una cuota cuyo ahorro pagó un egreso', async () => {
        const beto = await member('Beto');
        const voucher = await paidFee(beto);
        const movement = await groups.addLiquidityMovement(groupId, { type: 'out', amount: 15, description: 'Beto', period: '2026-09', date: '2026-09-12T15:00:00Z' }) as { id: string };
        await savings.pay(groupId, { movementIds: [movement.id], userId: beto }, 'admin');

        await expect(charges.deleteVoucherById(voucher, 'prueba', 'admin')).rejects.toBeInstanceOf(ConflictException);
        expect(await voucherExists(voucher)).toBe(true);
    });

    it('sí borra el comprobante de una cuota cuyo ahorro nadie usó', async () => {
        const caro = await member('Caro');
        const voucher = await paidFee(caro);
        await charges.deleteVoucherById(voucher, 'prueba', 'admin');
        expect(await voucherExists(voucher)).toBe(false);
        expect(await integrity()).toEqual([]);
    });
});
