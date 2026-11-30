import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesSuspensionService } from '../src/charges/charges-suspension.service';
import { LoansService } from '../src/loans/loans.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import { rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

// "Cruzar ahorro con deuda" (Panel de Suspensión) en un grupo con bolsas de capital: solo se
// puede usar el ahorro que está libre en caja; lo que está prestado a otros socios no. Sin este
// tope la bolsa quedaba con dinero libre negativo (lo encontró la simulación del año 2027).
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Cruzar ahorro con deuda con bolsas de capital (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const capital = new CapitalBooksService(db);
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService, capital);
    const suspension = new ChargesSuspensionService(db, capital);
    const loans = new LoansService(db, queue, capital);
    let groupId: string;
    const ids = { Ana: '', Beto: '' };

    const pay = async (userId: string, type: string, amount: number, period: string, paidAt: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
            [groupId, userId, type, amount, `${period}-16T04:59:59Z`, period],
        ))[0].id;
        await charges.processBatchPayment({ charges: [{ id, amount }], notes: '', paidAt, groupId });
    };

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2027, $2) RETURNING id`,
            [`cruce-${randomUUID().slice(0, 8)}`, JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'none' },
                loans: { enabled: true, interestRate: 5, paymentDayOfMonth: 15, fineType: 'none' },
            })],
        ))[0].id;
        for (const name of Object.keys(ids) as Array<keyof typeof ids>) {
            ids[name] = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
                 VALUES ($1, 'Prueba', $2, $3, 'x', true) RETURNING id`,
                [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`],
            ))[0].id;
            await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ids[name]]);
            for (const m of ['01', '02', '03']) await pay(ids[name], 'fee', 20, `2027-${m}`, `2027-${m}-10T15:00:00Z`);
        }
        // $100 a Beto: lo financian las cuotas de los dos ($60 + $60 libres → $50 c/u).
        await loans.createLoan({ groupId, userId: ids.Beto, amount: 100, interestRate: 5, termMonths: 2, simulatedDate: '2027-04-01T15:00:00Z' });
    });
    afterAll(async () => { await db.getPool().end(); });

    it('solo cruza lo libre y ninguna bolsa queda negativa', async () => {
        const before = await capital.loadBooks(db, groupId);
        expect(before.members[ids.Beto].fee.free).toBe(1000);
        const result = await suspension.settleMemberSavings(groupId, ids.Beto, '2027-06-20T15:00:00Z', 'admin');
        // Beto tiene $60 de cuotas, $50 están en su propio préstamo: solo $10 se pueden cruzar.
        expect(result.applied).toBe(10);
        expect(result.lentSavings).toBe(50);
        expect(await capital.listNegativeBuckets()).toEqual([]);
        expect(rowsOf(await db.query(LEDGER_INTEGRITY_SQL))).toEqual([]);
    });

    it('cuando el préstamo devuelve capital, lo que vuelve se puede cruzar después', async () => {
        const [first] = rowsOf<{ id: string; pending: number }>(await db.query(
            `SELECT id, (amount - COALESCE(paid_amount, 0))::float AS pending FROM charges
             WHERE group_id = $1 AND user_id = $2 AND type = 'loan_capital' AND status <> 'paid' ORDER BY due_date LIMIT 1`,
            [groupId, ids.Beto],
        ));
        // Beto paga lo que falta de la cuota; ese capital vuelve a las bolsas que lo financiaron.
        await charges.processBatchPayment({ charges: [{ id: first.id, amount: first.pending }], notes: '', paidAt: '2027-06-21T15:00:00Z', groupId });
        const again = await suspension.settleMemberSavings(groupId, ids.Beto, '2027-06-22T15:00:00Z', 'admin');
        expect(again.applied).toBeGreaterThan(0);
        expect(await capital.listNegativeBuckets()).toEqual([]);
        expect(rowsOf(await db.query(LEDGER_INTEGRITY_SQL))).toEqual([]);
    });
});
