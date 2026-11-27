import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesReportsService } from '../src/charges/charges-reports.service';
import { AnnualCloseoutService } from '../src/charges/annual-closeout.service';
import { LoansService } from '../src/loans/loans.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import { ExtraSavingsService } from '../src/capital/extra-savings.service';
import { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import { loadGroupCash, rowsOf } from '../src/capital/group-cash';
import { closeoutEntitlementCents } from '../src/charges/annual-closeout-calculator';
import { toCents } from '../src/common/money';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';

// Cierre de diciembre de un grupo 2027 con bolsas de capital (docs/ahorro-extra.md §2.6–§2.9),
// contra PostgreSQL real: premios, cobertura del Fondo SOMA, aprobación, entrega con sus
// componentes nuevos y lo que se cobra después de aprobar.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Cierre 2027 con bolsas contra PostgreSQL real', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const capital = new CapitalBooksService(db);
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService, capital);
    const loans = new LoansService(db, queue, capital);
    const extraSavings = new ExtraSavingsService(db, charges, capital, queue);
    const reports = new ChargesReportsService(db, capital);
    const closeout = new AnnualCloseoutService(db, reports, queue, capital);

    let groupId: string;
    const ids = { Ana: '', Beto: '', Carla: '' };
    let carlaLoan = '';

    const integrity = async () => rowsOf<{ rule: string }>(await db.query(LEDGER_INTEGRITY_SQL));
    const pay = async (chargeId: string, amount: number, paidAt: string) =>
        charges.processBatchPayment({ charges: [{ id: chargeId, amount }], notes: '', paidAt, groupId });
    const newCharge = async (userId: string, type: string, amount: number, period: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
         VALUES ($1, $2, $3, $4, '2027-12-16T04:59:59Z', $5, 'pending') RETURNING id`,
        [groupId, userId, type, amount, period],
    ))[0].id;
    const loanCharges = async (loanId: string) => rowsOf<{ id: string; type: string; amount: number; period: string }>(await db.query(
        `SELECT id, type, amount::float AS amount, period FROM charges WHERE loan_id = $1 ORDER BY period, type`, [loanId],
    ));
    // Solo el reloj de Date: el driver de Postgres necesita los temporizadores reales.
    const inDecember = () => jest.useFakeTimers({
        now: new Date('2027-12-10T15:00:00Z'),
        doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance'],
    });

    beforeAll(async () => {
        await db.onModuleInit();
        const suffix = randomUUID().slice(0, 8);
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config, annual_rules) VALUES ($1, $1, 2027, $2, $3) RETURNING id`,
            [`cierre-${suffix}`, JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'none' },
                agasajo: { enabled: true, amount: 60, fineType: 'none' },
                loans: { enabled: true, interestRate: 2, paymentDayOfMonth: 15, fineType: 'none' },
                extraSavings: { enabled: true },
            }), JSON.stringify({ thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50, rewardPercent: 10 })],
        ))[0].id;
        for (const name of Object.keys(ids) as Array<keyof typeof ids>) {
            ids[name] = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
                 VALUES ($1, 'Prueba', $2, $3, 'x', true) RETURNING id`,
                [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${suffix}@test.local`],
            ))[0].id;
            await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ids[name]]);
            for (const month of ['01', '02', '03']) {
                await pay(await newCharge(ids[name], 'fee', 20, `2027-${month}`), 20, `2027-${month}-05T15:00:00Z`);
            }
            if (name !== 'Carla') await pay(await newCharge(ids[name], 'agasajo', 60, '2027-01'), 60, '2027-01-20T15:00:00Z');
        }
        await extraSavings.registerDeposit(groupId, { userId: ids.Ana, amount: 100, paidAt: '2027-03-20T15:00:00Z' });

        // Beto paga su préstamo completo; Carla solo la primera cuota de capital.
        const beto = await loans.createLoan({ groupId, userId: ids.Beto, amount: 100, interestRate: 2, termMonths: 2, simulatedDate: '2027-04-10T15:00:00Z' });
        for (const c of await loanCharges(beto.loanId)) await pay(c.id, c.amount, '2027-06-01T15:00:00Z');
        const carla = await loans.createLoan({ groupId, userId: ids.Carla, amount: 60, interestRate: 2, termMonths: 2, simulatedDate: '2027-04-11T15:00:00Z' });
        carlaLoan = carla.loanId;
        const first = (await loanCharges(carlaLoan)).find((c) => c.type === 'loan_capital')!;
        await pay(first.id, first.amount, '2027-05-12T15:00:00Z');
        expect(await integrity()).toEqual([]);
    });
    afterEach(() => jest.useRealTimers());
    afterAll(async () => { await db.getPool().end(); });

    it('el borrador muestra el interés por bolsa, el fondo de premios y lo que no volvió', async () => {
        const preview = await closeout.getPreview(groupId, 2027);
        const cap = preview.capital!;
        // Interés cobrado: $4 del préstamo de Beto + $1.20 de la primera cuota de Carla… solo lo pagado.
        expect(cap.totalEarned).toBeGreaterThan(0);
        expect(cap.pool).toBe(Math.round(cap.totalEarned * 10) / 100);
        expect(cap.rewards.error).toBe('Elige a quién premiar');
        expect(cap.ventures).toHaveLength(1);
        expect(cap.ventures[0]).toMatchObject({ key: `loan:${carlaLoan}`, pending: 30, coverable: 30, covered: 0 });
        // Ana recibe su extra completo (depósito + lo que ganó − su aporte al premio), sin la regla del umbral.
        const ana = preview.members.find((m) => m.userId === ids.Ana)!;
        const extra = ana.capital!.buckets.extra;
        expect(ana.extraRefund).toBeCloseTo(extra.contributed + extra.earned - extra.rewardContribution - extra.lost, 2);
        await expect((async () => { inDecember(); return closeout.freeze(groupId, 2027, 'admin'); })()).rejects.toThrow('Elige a quién premiar');
    });

    it('premios y cobertura se guardan en el borrador y cuadran con la caja', async () => {
        await closeout.setRewards(groupId, 2027, { mode: 'proportional', winners: [{ userId: ids.Beto }] }, 'admin');
        await closeout.setAgasajoMode(groupId, 2027, 'all', [], 'admin');
        const preview = await closeout.setLossCoverage(groupId, 2027, { coverage: [{ key: `loan:${carlaLoan}`, amount: 15 }] }, 'admin');
        const cap = preview.capital!;
        expect(cap.rewards.error).toBeNull();
        expect(cap.rewards.prizes[ids.Beto]).toBe(cap.pool);
        expect(cap.ventures[0].covered).toBe(15);
        // Todo lo que se entrega más lo que queda en el Fondo SOMA es exactamente la caja.
        const cash = await loadGroupCash(db, groupId);
        const owed = preview.members.reduce((s, m) => s + closeoutEntitlementCents(m), 0);
        expect(owed + toCents(cap.fund.after)).toBe(toCents(cash.cash));
        const wrong = await closeout.setRewards(groupId, 2027, { mode: 'manual_percent', winners: [{ userId: ids.Beto, percent: 60 }] }, 'admin');
        expect(wrong.capital!.rewards.error).toBe('Los porcentajes deben sumar 100 %');
        await closeout.setRewards(groupId, 2027, { mode: 'proportional', winners: [{ userId: ids.Beto }] }, 'admin');
    });

    it('al aprobar se congela todo y la entrega guarda ahorro extra y premio por separado', async () => {
        inDecember();
        const frozen = await closeout.freeze(groupId, 2027, 'admin');
        expect(frozen.status).toBe('frozen');
        const snapshot = rowsOf<{ snapshot: { version: number; capital: unknown } }>(await db.query(
            'SELECT snapshot FROM annual_closeouts WHERE group_id = $1 AND year = 2027', [groupId],
        ))[0].snapshot;
        expect(snapshot.version).toBe(4);
        expect(snapshot.capital).toBeTruthy();
        await expect(closeout.setRewards(groupId, 2027, { mode: 'equal', winners: [{ userId: ids.Ana }] }, 'admin')).rejects.toThrow('aprobado');

        const beto = frozen.members.find((m) => m.userId === ids.Beto)!;
        await closeout.recordPayout(groupId, 2027, {
            userId: ids.Beto, amount: beto.remaining, paidAt: '2027-12-10T15:00:00Z', method: 'cash',
            reference: 'EFECTIVO', idempotencyKey: randomUUID(), debtReviewed: false,
        }, 'admin');
        const row = rowsOf<{ reward: number; fee: number; amount: number }>(await db.query(
            `SELECT reward_amount::float AS reward, fee_amount::float AS fee, amount::float AS amount
             FROM annual_closeout_payouts WHERE group_id = $1 AND user_id = $2`, [groupId, ids.Beto],
        ))[0];
        expect(row.reward).toBe(beto.rewardAmount);
        expect(row.amount).toBe(beto.remaining);

        const ana = frozen.members.find((m) => m.userId === ids.Ana)!;
        await closeout.recordPayout(groupId, 2027, {
            userId: ids.Ana, amount: ana.remaining, paidAt: '2027-12-10T15:00:00Z', method: 'cash',
            reference: 'EFECTIVO', idempotencyKey: randomUUID(), debtReviewed: false,
        }, 'admin');
        const anaRow = rowsOf<{ extra: number }>(await db.query(
            `SELECT extra_amount::float AS extra FROM annual_closeout_payouts WHERE group_id = $1 AND user_id = $2`, [groupId, ids.Ana],
        ))[0];
        expect(anaRow.extra).toBe(ana.extraRefund);
        expect(await integrity()).toEqual([]);
    });

    it('lo que Carla paga después de aprobar se entrega a los financiadores en la parte no cubierta', async () => {
        const before = await closeout.getPreview(groupId, 2027);
        expect(before.capital!.lateRecovery).toBe(0);
        for (const c of await loanCharges(carlaLoan)) {
            const status = rowsOf<{ status: string }>(await db.query('SELECT status FROM charges WHERE id = $1', [c.id]))[0].status;
            if (status !== 'paid') await pay(c.id, c.amount, '2027-12-12T15:00:00Z');
        }
        const after = await closeout.getPreview(groupId, 2027);
        const recovered = after.members.reduce((s, m) => s + (m.recoveryAmount ?? 0), 0);
        expect(recovered).toBeGreaterThan(0);
        expect(after.capital!.lateRecovery).toBeCloseTo(recovered, 2);
        // Ya entregado todo lo aprobado, a quien financió le queda por entregar solo lo recuperado.
        for (const id of [ids.Ana, ids.Beto]) {
            const m = after.members.find((x) => x.userId === id)!;
            expect(m.remaining).toBeCloseTo(m.recoveryAmount ?? 0, 2);
        }
        expect(await integrity()).toEqual([]);
    });
});
