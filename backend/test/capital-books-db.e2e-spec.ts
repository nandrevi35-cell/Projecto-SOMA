import { ConflictException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { LoansService } from '../src/loans/loans.service';
import { ExtraActivitiesService } from '../src/extra-activities/extra-activities.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import { ExtraSavingsService } from '../src/capital/extra-savings.service';
import { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import { rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL, LedgerIntegrityService } from '../src/charges/ledger-integrity.service';

// Bolsas de capital, ahorro extra y actividades como inversión (docs/ahorro-extra.md), contra un
// PostgreSQL real con todas las migraciones. Reproduce los ejemplos §6.1 (préstamo de $350) y
// §6.2 (el chancho de $200) y, tras cada paso, exige que la verificación nocturna quede en cero.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Bolsas de capital contra PostgreSQL real', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const capital = new CapitalBooksService(db);
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService, capital);
    const loans = new LoansService(db, queue, capital);
    const activities = new ExtraActivitiesService(db, capital);
    const extraSavings = new ExtraSavingsService(db, charges, capital, queue);
    const integrityService = new LedgerIntegrityService(db, queue, capital);

    let groupId: string;
    const ids: Record<'Ana' | 'Beto' | 'Carla' | 'Diego', string> = { Ana: '', Beto: '', Carla: '', Diego: '' };

    const config = {
        fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'fixed', fineAmount: 2 },
        agasajo: { enabled: true, amount: 60, fineType: 'none' },
        loans: { enabled: true, interestRate: 2, paymentDayOfMonth: 15, fineType: 'none' },
        extraActivity: { enabled: true, fineType: 'none' },
        extraSavings: { enabled: true },
    };

    const integrity = async () => {
        const sql = rowsOf<{ rule: string; id: string; detail: string }>(await db.query(LEDGER_INTEGRITY_SQL));
        const negatives = await integrityService.negativeCapitalBuckets();
        return [...sql, ...negatives];
    };
    const charge = async (userId: string, type: string, amount: number, period: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
         VALUES ($1, $2, $3, $4, '2027-12-16T04:59:59Z', $5, 'pending') RETURNING id`,
        [groupId, userId, type, amount, period],
    ))[0].id;
    const payAll = async (userId: string, type: string, amount: number, period: string, paidAt: string) => {
        const id = await charge(userId, type, amount, period);
        await charges.processBatchPayment({ charges: [{ id, amount }], notes: '', paidAt, groupId });
    };
    const fundingsOf = async (column: 'loan_id' | 'activity_id', id: string) => rowsOf<{ user_id: string | null; bucket: string; amount: number }>(await db.query(
        `SELECT user_id, bucket, amount::float AS amount FROM capital_fundings WHERE ${column} = $1`, [id],
    ));
    const sumBucket = (rows: Array<{ bucket: string; amount: number }>, bucket: string) =>
        Math.round(rows.filter((r) => r.bucket === bucket).reduce((s, r) => s + r.amount * 100, 0)) / 100;
    const one = (rows: Array<{ user_id: string | null; bucket: string; amount: number }>, bucket: string, name: keyof typeof ids) =>
        rows.find((r) => r.bucket === bucket && r.user_id === ids[name])?.amount ?? 0;

    beforeAll(async () => {
        await db.onModuleInit();
        const suffix = randomUUID().slice(0, 8);
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2027, $2) RETURNING id`,
            [`capital-${suffix}`, JSON.stringify(config)],
        ))[0].id;
        for (const name of Object.keys(ids) as Array<keyof typeof ids>) {
            ids[name] = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
                 VALUES ($1, 'Prueba', $2, $3, 'x', true) RETURNING id`,
                [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${suffix}@test.local`],
            ))[0].id;
            await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ids[name]]);
        }
        // §6: cuotas de ene–mar ($60 c/u), agasajo de $60 (todos menos Diego).
        for (const name of Object.keys(ids) as Array<keyof typeof ids>) {
            for (const month of ['01', '02', '03']) await payAll(ids[name], 'fee', 20, `2027-${month}`, `2027-${month}-05T15:00:00Z`);
            if (name !== 'Diego') await payAll(ids[name], 'agasajo', 60, '2027-01', '2027-01-20T15:00:00Z');
        }
    });
    afterAll(async () => { await db.getPool().end(); });

    it('depósitos de ahorro extra: mínimo, cargo pagado y libro en cero', async () => {
        await expect(extraSavings.registerDeposit(groupId, { userId: ids.Ana, amount: 10, paidAt: '2027-03-20T15:00:00Z' }))
            .rejects.toBeInstanceOf(BadRequestException);
        await extraSavings.registerDeposit(groupId, { userId: ids.Ana, amount: 200, paidAt: '2027-03-20T15:00:00Z' });
        // Segundo depósito del mismo mes: suma al cargo del mes, con su propio comprobante.
        await extraSavings.registerDeposit(groupId, { userId: ids.Ana, amount: 100, paidAt: '2027-03-25T15:00:00Z' });
        await extraSavings.registerDeposit(groupId, { userId: ids.Beto, amount: 50, paidAt: '2027-03-22T15:00:00Z' });
        const anaCharge = rowsOf<{ amount: number; paid: number; status: string }>(await db.query(
            `SELECT amount::float AS amount, paid_amount::float AS paid, status FROM charges
             WHERE group_id = $1 AND user_id = $2 AND type = 'extra_savings'`, [groupId, ids.Ana],
        ));
        expect(anaCharge).toEqual([{ amount: 300, paid: 300, status: 'paid' }]);
        expect((await extraSavings.listDeposits(groupId, ids.Ana)).map((d) => d.amount).sort()).toEqual([100, 200]);
        expect(await integrity()).toEqual([]);
    });

    it('§6.1: el préstamo de $350 se financia 25 % extra y 75 % grupo, en proporción a lo libre', async () => {
        const { loanId } = await loans.createLoan({ groupId, userId: ids.Diego, amount: 350, interestRate: 2, termMonths: 5, simulatedDate: '2027-04-10T15:00:00Z' });
        const rows = await fundingsOf('loan_id', loanId);
        expect(sumBucket(rows, 'extra')).toBe(87.5);
        expect(sumBucket(rows, 'agasajo')).toBe(131.25);
        expect(sumBucket(rows, 'fee')).toBe(131.25);
        expect(one(rows, 'extra', 'Ana')).toBe(75);
        expect(one(rows, 'extra', 'Beto')).toBe(12.5);
        for (const name of ['Ana', 'Beto', 'Carla'] as const) expect(one(rows, 'agasajo', name)).toBe(43.75);
        expect(one(rows, 'agasajo', 'Diego')).toBe(0);
        // Quien pide el préstamo también lo financia con su cuota.
        expect([32.81, 32.82]).toContain(one(rows, 'fee', 'Diego'));
        expect(await integrity()).toEqual([]);
    });

    it('§6.2: el chancho se financia con lo libre y su ganancia vuelve como interés', async () => {
        const created = await activities.createActivity({
            groupId, name: 'Chancho', unitLabel: 'lb', termMonths: 1, paymentDeadlineDay: 15, investmentCost: 200,
            assignments: [
                { memberId: ids.Ana, quantity: 40, pricePerUnit: 3 },
                { memberId: ids.Beto, quantity: 30, pricePerUnit: 3 },
                { memberId: ids.Carla, quantity: 30, pricePerUnit: 3 },
            ],
            simulatedDate: '2027-04-12T15:00:00Z',
        });
        const activityId = String(created.activityId);
        const rows = await fundingsOf('activity_id', activityId);
        expect(sumBucket(rows, 'extra')).toBe(50);
        expect(sumBucket(rows, 'agasajo')).toBe(48.75);
        expect(sumBucket(rows, 'fee')).toBe(101.25);
        expect(one(rows, 'extra', 'Ana')).toBe(42.86);
        expect(one(rows, 'extra', 'Beto')).toBe(7.14);

        // Se cobran las tres ventas: $300 = $200 de capital + $100 de ganancia.
        const sales = rowsOf<{ id: string; amount: number }>(await db.query(
            `SELECT id, amount::float AS amount FROM charges WHERE activity_id = $1 AND type = 'extra_activity'`, [activityId],
        ));
        expect(sales).toHaveLength(3);
        for (const sale of sales) {
            await charges.processBatchPayment({ charges: [{ id: sale.id, amount: sale.amount }], notes: '', paidAt: '2027-05-10T15:00:00Z', groupId });
        }
        const venture = await capital.getVentureFundings({ activityId });
        expect(venture).toMatchObject({ funded: true, principal: 200, capitalReturned: 200, earned: 100 });
        const earned = (bucket: string, name: keyof typeof ids) =>
            venture.shares.find((s) => s.bucket === bucket && s.userId === ids[name])?.earned ?? 0;
        expect(earned('extra', 'Ana')).toBe(21.43);
        expect(earned('extra', 'Beto')).toBe(3.57);
        for (const name of ['Ana', 'Beto', 'Carla'] as const) expect(earned('agasajo', name)).toBe(8.13);
        expect(await integrity()).toEqual([]);
    });

    it('una venta externa entra a caja y se reparte como ganancia; revertirla la quita', async () => {
        const activityId = rowsOf<{ id: string }>(await db.query(`SELECT id FROM extra_activities WHERE group_id = $1`, [groupId]))[0].id;
        const before = await loans.getLiquidity(groupId);
        const { saleId } = await activities.registerExternalSale(activityId, { amount: 40, soldAt: '2027-05-11T15:00:00Z', buyerNote: 'Vecino' }, 'admin');
        expect((await loans.getLiquidity(groupId)).availableLiquidity).toBeCloseTo(before.availableLiquidity + 40, 2);
        expect((await capital.getVentureFundings({ activityId })).earned).toBe(140);
        await activities.reverseExternalSale(activityId, saleId, 'Se registró dos veces', 'admin');
        expect((await capital.getVentureFundings({ activityId })).earned).toBe(100);
        expect(await integrity()).toEqual([]);
    });

    it('el Fondo SOMA es el efectivo que no es de ninguna bolsa', async () => {
        const books = await capital.getGroupBooks(groupId);
        if (!books.enabled) throw new Error('el grupo 2027 debe llevar bolsas');
        const membersFree = (['fee', 'agasajo', 'extra'] as const).reduce((s, b) => s + books.totals[b].free, 0);
        expect(books.somaFund.free).toBeCloseTo(books.cash - membersFree, 2);
        // Todo el efectivo viene de aportes, depósitos y ventas: no hay multas ni movimientos.
        expect(books.somaFund.free).toBeCloseTo(0, 2);
        expect(books.warnings).toEqual([]);
    });

    it('no se puede borrar un depósito que ya está prestado; uno libre sí, y baja el cargo', async () => {
        const betoVoucher = (await extraSavings.listDeposits(groupId, ids.Beto))[0].voucher_id;
        await expect(charges.deleteVoucherById(betoVoucher, 'prueba', 'admin')).rejects.toBeInstanceOf(ConflictException);

        const { voucherId } = await extraSavings.registerDeposit(groupId, { userId: ids.Carla, amount: 30, paidAt: '2027-05-01T15:00:00Z' });
        await charges.deleteVoucherById(voucherId, 'prueba', 'admin');
        const carla = rowsOf<unknown>(await db.query(`SELECT 1 FROM charges WHERE group_id = $1 AND user_id = $2 AND type = 'extra_savings'`, [groupId, ids.Carla]));
        expect(carla).toEqual([]);
        expect(await integrity()).toEqual([]);
    });

    it('retiro: se entrega lo libre en el corte, el resto espera y su extra deja de financiar', async () => {
        const anaBooks = await capital.getMemberBooks(groupId, ids.Ana);
        if (!anaBooks.enabled) throw new Error('el grupo 2027 debe llevar bolsas');
        const freeBefore = anaBooks.buckets.extra;
        const { withdrawalId } = await extraSavings.requestWithdrawal(ids.Ana, groupId, { amount: 280, reason: 'Matrícula' });
        await expect(extraSavings.requestWithdrawal(ids.Ana, groupId, { amount: 10 })).rejects.toBeInstanceOf(ConflictException);
        await extraSavings.approveWithdrawal(groupId, withdrawalId, {}, 'admin');

        // No se entrega más de lo libre (lo demás está prestado a Diego).
        await expect(extraSavings.deliverWithdrawal(groupId, withdrawalId, { amount: freeBefore.free + 1, method: 'cash' }, 'admin'))
            .rejects.toBeInstanceOf(BadRequestException);
        const cashBefore = (await loans.getLiquidity(groupId)).availableLiquidity;
        await extraSavings.deliverWithdrawal(groupId, withdrawalId, { amount: 200, method: 'cash', idempotencyKey: `w-${withdrawalId}` }, 'admin');
        // Reintentar la misma entrega no la duplica.
        expect(await extraSavings.deliverWithdrawal(groupId, withdrawalId, { amount: 200, method: 'cash', idempotencyKey: `w-${withdrawalId}` }, 'admin'))
            .toMatchObject({ duplicate: true });
        expect((await loans.getLiquidity(groupId)).availableLiquidity).toBeCloseTo(cashBefore - 200, 2);
        const [w] = await extraSavings.listWithdrawals(groupId, ids.Ana);
        expect(w).toMatchObject({ status: 'approved', delivered: 200, remaining: 80 });

        // Con el retiro en espera, el extra de Ana no financia el préstamo nuevo.
        const { loanId } = await loans.createLoan({ groupId, userId: ids.Carla, amount: 40, interestRate: 2, termMonths: 2, simulatedDate: '2027-05-12T15:00:00Z' });
        const rows = await fundingsOf('loan_id', loanId);
        expect(one(rows, 'extra', 'Ana')).toBe(0);
        expect(rows.reduce((s, r) => s + r.amount, 0)).toBeCloseTo(40, 2);
        expect(await integrity()).toEqual([]);
    });

    it('un grupo 2026 no lleva bolsas: el préstamo no se financia', async () => {
        const suffix = randomUUID().slice(0, 8);
        const oldGroup = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2026, $2) RETURNING id`,
            [`viejo-${suffix}`, JSON.stringify(config)],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [oldGroup, ids.Ana]);
        const { loanId } = await loans.createLoan({ groupId: oldGroup, userId: ids.Ana, amount: 100, interestRate: 2, termMonths: 2, simulatedDate: '2026-05-10T15:00:00Z' });
        expect(await fundingsOf('loan_id', loanId)).toEqual([]);
        await expect(extraSavings.registerDeposit(oldGroup, { userId: ids.Ana, amount: 50, paidAt: '2026-05-10T15:00:00Z' }))
            .rejects.toBeInstanceOf(BadRequestException);
        expect(await integrity()).toEqual([]);
    });
});
