import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { rowsOf } from '../src/capital/group-cash';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesReportsService } from '../src/charges/charges-reports.service';
import { CashStatementService } from '../src/charges/cash-statement.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

// Estado de cuenta de la caja contra el esquema real: con pagos de socios, un préstamo, una salida
// no oficial devuelta en parte y un ingreso, el saldo al cerrar cada mes debe ser el mismo
// "Capital disponible" que arma el Resumen (GeneralSummaryTab: arrastre + neto de cada mes).
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Estado de cuenta de la caja (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const reports = new ChargesReportsService(db);
    const statement = new CashStatementService(db);
    let groupId: string;
    let ana: string;

    const charge = async (type: string, amount: number, period: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status) VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
        [groupId, ana, type, amount, `${period}-16T04:59:59.999Z`, period],
    ))[0].id;

    beforeAll(async () => {
        await db.onModuleInit();
        const name = `caja-${randomUUID().slice(0, 8)}`;
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year) VALUES ($1, $1, 2026) RETURNING id`, [name],
        ))[0].id;
        ana = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
             VALUES ('ANA', 'pérez', $1, $2, 'x', true, '0991234567') RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `ana-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ana]);

        // Enero: dos cuotas pagadas (una con centavos). Febrero: préstamo de 30 y una salida no
        // oficial de 12,50; en marzo se devuelven 5 de esa salida y entra una rifa de 7,25.
        await charges.processBatchPayment({ charges: [{ id: await charge('fee', 20.1, '2026-01'), amount: 20.1 }], notes: '', paidAt: '2026-01-10T15:00:00Z', groupId });
        await charges.processBatchPayment({ charges: [{ id: await charge('fee', 20, '2026-02'), amount: 20 }], notes: '', paidAt: '2026-02-05T15:00:00Z', groupId });
        await db.query(`INSERT INTO loans (group_id, user_id, amount, rules_config, created_at) VALUES ($1, $2, 30, '{}', '2026-02-20 15:00:00')`, [groupId, ana]);
        const out = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO liquidity_movements (group_id, type, amount, paid_amount, description, period, date) VALUES ($1, 'out', 12.5, 5, 'Libreta', '2026-02', '2026-02-25 15:00:00') RETURNING id`, [groupId],
        ))[0].id;
        await db.query(`INSERT INTO liquidity_movement_payments (movement_id, amount, paid_at) VALUES ($1, 5, '2026-03-03 15:00:00')`, [out]);
        await db.query(`INSERT INTO liquidity_movements (group_id, type, amount, description, period, date) VALUES ($1, 'in', 7.25, 'Rifa', '2026-03', '2026-03-08 15:00:00')`, [groupId]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('cada entrada trae el saldo que dejó, con nombres legibles', async () => {
        const result = await statement.getYear(groupId, 2026);
        expect(result.entries.map((e) => [e.kind, e.title, e.amount, e.balanceAfter])).toEqual([
            ['payment', 'Pago de Pérez - Ana', 20.1, 20.1],
            ['payment', 'Pago de Pérez - Ana', 20, 40.1],
            ['loan', 'Préstamo a Pérez - Ana', -30, 10.1],
            ['movement_out', 'Libreta', -12.5, -2.4],
            ['movement_recovery', 'Devolución: Libreta', 5, 2.6],
            ['movement_in', 'Rifa', 7.25, 9.85],
        ]);
        expect(result.entries[0].detail).toBe('Cuota');
    });

    it('el saldo al cerrar cada mes es el "Capital disponible" del Resumen', async () => {
        const result = await statement.getYear(groupId, 2026);
        let carry = 0;
        for (const month of result.months) {
            const m = await reports.getMonthlyMetrics(groupId, month.month);
            carry += m.cashReconciliation.voucherTotal - m.global.monthlyDisbursed + m.global.monthlyLiquidityNet - (m.global.closeoutPayoutsMonthly ?? 0);
            expect(month.closing).toBeCloseTo(carry, 2);
        }
        expect(result.balance).toBe(9.85);
    });
});
