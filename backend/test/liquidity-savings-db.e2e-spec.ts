import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesReportsService } from '../src/charges/charges-reports.service';
import { CashStatementService } from '../src/charges/cash-statement.service';
import { AnnualCloseoutService } from '../src/charges/annual-closeout.service';
import { GroupsService } from '../src/groups/groups.service';
import { LiquiditySavingsService } from '../src/groups/liquidity-savings.service';
import { loadGroupCash, rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';

// Pagar un egreso no oficial con el ahorro de un socio (docs/pago-de-egreso-con-ahorro.md) contra
// Postgres real. Caso real: a Jona le faltaban $90 de un egreso de $400 y en diciembre se pagan con
// su ahorro de cuota. No entra efectivo a la caja; su entrega del cierre baja $90.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Egreso pagado con ahorro (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const reports = new ChargesReportsService(db);
    const statement = new CashStatementService(db);
    const closeout = new AnnualCloseoutService(db, reports, queue);
    const groups = new GroupsService(db, {} as unknown as TimeService, charges);
    const savings = new LiquiditySavingsService(db);
    const DEC13 = new Date('2026-12-13T15:00:00Z');
    let groupId: string;
    let jona: string;
    let otro: string;
    let egreso: string;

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
    const cash = async () => (await loadGroupCash(db, groupId)).cash;
    const card = async () => (await reports.getMonthlyMetrics(groupId, '2026-12')).global.physicalCash;
    const integrity = async () => rowsOf(await db.query(LEDGER_INTEGRITY_SQL));
    const preview = async (userId: string) => (await closeout.getPreview(groupId, 2026)).members.find((m) => m.userId === userId)!;

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`egreso-ahorro-${randomUUID().slice(0, 8)}`, JSON.stringify({ fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, skipDecember: true, fineType: 'none' } })],
        ))[0].id;
        jona = await member('Jona');
        otro = await member('Otro');
        for (const month of [1, 2, 3, 4, 5]) await paidFee(jona, month);
        await paidFee(otro, 1);
        const movement = await groups.addLiquidityMovement(groupId, { type: 'out', amount: 100, description: 'Jona', period: '2026-09', date: '2026-09-12T15:00:00Z' }) as { id: string };
        egreso = movement.id;
        await groups.payLiquidityMovement(egreso, 10);
        // Fecha fija para que el estado de cuenta 2026 no dependa del día en que corre la prueba.
        await db.query(`UPDATE liquidity_movement_payments SET paid_at = '2026-10-01T15:00:00' WHERE movement_id = $1`, [egreso]);
        savings.now = () => DEC13;
    });
    afterAll(async () => { await db.getPool().end(); });

    it('antes de diciembre no se puede', async () => {
        savings.now = () => new Date('2026-11-20T15:00:00Z');
        await expect(savings.pay(groupId, { movementIds: [egreso], userId: jona }, 'admin')).rejects.toBeInstanceOf(BadRequestException);
        expect((await savings.sources(groupId)).allowed).toBe(false);
        savings.now = () => DEC13;
    });

    it('lista a cada socio con su ahorro de cuota disponible', async () => {
        const sources = await savings.sources(groupId);
        expect(sources.allowed).toBe(true);
        expect(sources.members.map((m) => [m.userId, m.available])).toEqual(expect.arrayContaining([[jona, 100], [otro, 20]]));
    });

    it('no deja pagar más de lo que el socio tiene ahorrado', async () => {
        await expect(savings.pay(groupId, { movementIds: [egreso], userId: otro }, 'admin')).rejects.toBeInstanceOf(ConflictException);
        const [move] = rowsOf<{ paid_amount: string }>(await db.query('SELECT paid_amount FROM liquidity_movements WHERE id = $1', [egreso]));
        expect(Number(move.paid_amount)).toBe(10);
    });

    it('paga los $90 con el ahorro de Jona: el egreso queda pagado, la caja no cambia y el cierre le entrega $90 menos', async () => {
        const cashBefore = await cash();
        expect(cashBefore).toBe(30); // 120 cobrados − 100 de egreso + 10 devueltos
        expect(await card()).toBe(30);
        expect((await preview(jona)).feeRefund).toBe(100);

        const result = await savings.pay(groupId, { movementIds: [egreso], userId: jona }, 'admin');
        expect(result).toMatchObject({ applied: 90, savingsLeft: 10 });

        const [move] = rowsOf<{ paid_amount: string }>(await db.query('SELECT paid_amount FROM liquidity_movements WHERE id = $1', [egreso]));
        expect(Number(move.paid_amount)).toBe(100);
        expect(await cash()).toBe(30);
        expect(await card()).toBe(30);
        const mine = await preview(jona);
        expect(mine.feeRefund).toBe(10);
        expect(mine).toMatchObject({ savingsUsed: 90 });
        expect((await preview(otro)).feeRefund).toBe(20);
        // Lo que queda en caja alcanza justo para lo que se entrega en el cierre.
        expect((await closeout.getPreview(groupId, 2026)).totals.entitlement).toBe(30);
        expect(await integrity()).toEqual([]);

        // La lista dice quién lo pagó y el disponible baja.
        const listed = (await groups.getLiquidityMovements(groupId)) as { id: string; savings_payments: { amount: string; user_id: string }[] }[];
        expect(listed.find((m) => m.id === egreso)!.savings_payments).toEqual([expect.objectContaining({ user_id: jona })]);
        const sources = await savings.sources(groupId);
        expect(sources.members.find((m) => m.userId === jona)!.available).toBe(10);
    });

    it('el estado de cuenta no lo muestra como dinero que volvió y cierra igual que la tarjeta', async () => {
        const year = await statement.getYear(groupId, 2026);
        const recovered = year.entries.filter((e) => e.kind === 'movement_recovery');
        expect(recovered.reduce((sum, e) => sum + Number(e.amount), 0)).toBe(10);
        expect(year.balance).toBeCloseTo(await card(), 2);
    });

    it('deshacer devuelve el ahorro y el egreso vuelve a deber $90', async () => {
        const [payment] = rowsOf<{ id: string }>(await db.query(
            'SELECT id FROM liquidity_movement_payments WHERE movement_id = $1 AND savings_user_id IS NOT NULL', [egreso]));
        expect(await savings.undo(payment.id)).toEqual({ undone: 90 });
        const [move] = rowsOf<{ paid_amount: string }>(await db.query('SELECT paid_amount FROM liquidity_movements WHERE id = $1', [egreso]));
        expect(Number(move.paid_amount)).toBe(10);
        expect((await preview(jona)).feeRefund).toBe(100);
        expect(await cash()).toBe(30);
        expect(await integrity()).toEqual([]);
    });
});
