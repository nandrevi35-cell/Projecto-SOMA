import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { loadGroupCash, rowsOf } from '../src/capital/group-cash';
import { listSomaFineMovements } from '../src/capital/soma-fines';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesReportsService } from '../src/charges/charges-reports.service';
import { CashStatementService } from '../src/charges/cash-statement.service';
import { SomaFinesService } from '../src/charges/soma-fines.service';
import { GroupsService } from '../src/groups/groups.service';
import { buildAccountStatement } from '../src/personal-management/account-statement';
import type { TimeService } from '../src/time/time.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

// Multas al Fondo SOMA (docs/multas-al-fondo-soma.md) contra el esquema real: con la opción
// encendida, toda multa cobrada (la de un pago y una multa congelada) sale de la caja el día en
// que se cobró, y la caja, la tarjeta "Capital disponible" y el estado de cuenta siguen cuadrando.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Multas al Fondo SOMA (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const reports = new ChargesReportsService(db);
    const statement = new CashStatementService(db);
    const somaFines = new SomaFinesService(db);
    let groupId: string;
    let ana: string;

    const charge = async (type: string, amount: number, period: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status) VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
        [groupId, ana, type, amount, `${period}-06T04:59:59.999Z`, period],
    ))[0].id;

    beforeAll(async () => {
        await db.onModuleInit();
        const name = `multas-${randomUUID().slice(0, 8)}`;
        const config = { fees: { enabled: true, amount: 20, paymentDayOfMonth: 5, fineType: 'fixed', fineAmount: 2.5 } };
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2026, $2) RETURNING id`, [name, config],
        ))[0].id;
        ana = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
             VALUES ('ANA', 'pérez', $1, $2, 'x', true, '0991234567') RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `ana-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ana]);

        // Enero: cuota a tiempo. Febrero: cuota tarde con $2,50 de multa. Marzo: una multa
        // congelada de $4 (Panel de Suspensión) pagada.
        await charges.processBatchPayment({ charges: [{ id: await charge('fee', 20, '2026-01'), amount: 20 }], notes: '', paidAt: '2026-01-04T15:00:00Z', groupId });
        await charges.processBatchPayment({ charges: [{ id: await charge('fee', 20, '2026-02'), amount: 22.5, fine: 2.5 }], notes: '', paidAt: '2026-02-10T15:00:00Z', groupId });
        await charges.processBatchPayment({ charges: [{ id: await charge('fine', 4, '2026-03'), amount: 4 }], notes: '', paidAt: '2026-03-02T15:00:00Z', groupId });
    });
    afterAll(async () => { await db.getPool().end(); });

    it('apagada, las multas se quedan en la caja; el resumen cuenta lo cobrado', async () => {
        expect(await somaFines.overview(groupId)).toEqual({ enabled: false, collected: 6.5, count: 2, members: 1 });
        const cash = await loadGroupCash(db, groupId);
        expect(cash.somaFines).toBe(0);
        expect(cash.cash).toBeCloseTo(46.5, 2);
    });

    it('encendida, salen de la caja el día en que se cobraron y todo sigue cuadrando', async () => {
        await somaFines.setConfig(groupId, true, 'admin');
        const cash = await loadGroupCash(db, groupId);
        expect(cash.somaFines).toBe(6.5);
        expect(cash.cash).toBeCloseTo(40, 2);

        const feb = await reports.getMonthlyMetrics(groupId, '2026-02');
        expect(feb.global.somaFinesMonthly).toBe(2.5);
        expect(feb.global.somaFinesAllTime).toBe(2.5);
        const mar = await reports.getMonthlyMetrics(groupId, '2026-03');
        expect(mar.global.physicalCash).toBeCloseTo(40, 2);
        expect(mar.global.somaFinesAllTime).toBe(6.5);

        const result = await statement.getYear(groupId, 2026);
        expect(result.entries.filter((e) => e.kind === 'soma_fines').map((e) => [e.day, e.amount, e.title, e.detail])).toEqual([
            ['2026-02-10', -2.5, 'Multa al Fondo SOMA', 'Multa de Pérez - Ana'],
            ['2026-03-02', -4, 'Multa al Fondo SOMA', 'Multa de Pérez - Ana'],
        ]);
        // Cada multa va pegada justo debajo del pago en que vino.
        result.entries.forEach((e, i) => {
            if (e.kind !== 'soma_fines') return;
            expect(e.parentId).toBe(result.entries[i - 1].id);
            expect(result.entries[i - 1].kind).toBe('payment');
        });
        // El saldo al cerrar cada mes es el "Capital disponible" del Resumen (GeneralSummaryTab).
        let carry = 0;
        for (const month of result.months) {
            const m = await reports.getMonthlyMetrics(groupId, month.month);
            carry += m.cashReconciliation.voucherTotal - m.global.monthlyDisbursed + m.global.monthlyLiquidityNet
                - (m.global.closeoutPayoutsMonthly ?? 0) - (m.global.adminFeePayoutsMonthly ?? 0) - (m.global.somaFinesMonthly ?? 0);
            expect(month.closing).toBeCloseTo(carry, 2);
        }
        expect(result.balance).toBe(40);
    });

    it('los movimientos del fondo traen el socio, el concepto y el origen', async () => {
        const list = await listSomaFineMovements(db, groupId);
        expect(list.map((m) => [m.day, m.amount, m.memberName, m.chargeType, m.via])).toEqual([
            ['2026-02-10', 2.5, 'Pérez - Ana', 'fee', 'payment'],
            ['2026-03-02', 4, 'Pérez - Ana', 'fine', 'payment'],
        ]);
    });

    it('el estado de cuenta personal suma la caja del grupo y la multa no mueve el saldo de la cuenta', async () => {
        const entries = await statement.allEntries(groupId);
        const account = buildAccountStatement({ openingBalance: 100, personal: [{ id: 'gasto', day: '2026-02-11', amount: -10 }], groups: [{ id: groupId, name: 'Grupo', entries }], month: '2026-02' });
        expect(account.month_start).toBe(120);
        expect(account.rows.map((r) => [r.source, r.amount, r.balanceAfter])).toEqual([
            ['personal', -10, 132.5],
            ['group', 22.5, 142.5],
            ['group', -2.5, 142.5],
        ]);
        expect(account.month_end).toBe(132.5);
        // Saldo de la cuenta = propio + caja del grupo + Fondo SOMA.
        const march = buildAccountStatement({ openingBalance: 100, personal: [{ id: 'gasto', day: '2026-02-11', amount: -10 }], groups: [{ id: groupId, name: 'Grupo', entries }], month: '2026-12' });
        const cash = await loadGroupCash(db, groupId);
        expect(march.month_end).toBeCloseTo(90 + cash.cash + cash.somaFines, 2);
    });

    it('el guardado general de módulos conserva la opción', async () => {
        const groups = new GroupsService(db, {} as unknown as TimeService, charges);
        await groups.updateGroupConfig(groupId, { fees: { enabled: true, amount: 20, paymentDayOfMonth: 5 } }, 'admin');
        const row = rowsOf<{ modules_config: Record<string, unknown> }>(await db.query('SELECT modules_config FROM savings_groups WHERE id = $1', [groupId]))[0];
        expect(row.modules_config.finesToSomaFund).toEqual({ enabled: true });
    });
});
