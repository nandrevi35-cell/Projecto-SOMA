import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesSuspensionService } from '../src/charges/charges-suspension.service';
import { LoansService } from '../src/loans/loans.service';
import { rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

// Auditoría de diciembre de 2026 (docs/auditoria-funcionalidades-2026-12.md): pagos con ahorro
// sobre cargos vencidos y acciones de Suspensión sobre cargos con abonos. Cada caso termina con el
// libro sin excepciones (LEDGER_INTEGRITY_SQL).
//
// Multa del 10 % fija sobre lo que falta de la base: no depende del día en que corre la prueba.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Ahorro, multas y Suspensión sobre cargos con abonos (Postgres real)', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService);
    const suspension = new ChargesSuspensionService(db);
    const loans = new LoansService(db, queue);
    const AS_OF = '2026-12-15T15:00:00.000Z';
    const fine10 = { fineType: 'percentage_fixed', finePercentage: 10 };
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
    const addCharge = async (userId: string, type: string, amount: number, period: string, loanId: string | null = null) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount, loan_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', 0, $7) RETURNING id`,
        [groupId, userId, type, amount, new Date(`${period}-16T04:59:59Z`), period, loanId],
    ))[0].id;
    const pay = (id: string, amount: number, paidAt: string, fine = 0) =>
        charges.processBatchPayment({ charges: [{ id, amount, fine }], notes: '', paidAt, groupId });
    // Una cuota de ahorro pagada a tiempo.
    const savings = async (userId: string, period: string) => {
        const id = await addCharge(userId, 'fee', 20, period);
        await pay(id, 20, `${period}-10T15:00:00Z`);
        return id;
    };
    const charge = async (id: string) => rowsOf<{ status: string; paid_amount: string; fine_amount: string; amount: string }>(
        await db.query('SELECT status, paid_amount, fine_amount, amount FROM charges WHERE id = $1', [id]))[0];
    const integrity = async () => rowsOf<{ rule: string; id: string }>(await db.query(LEDGER_INTEGRITY_SQL));

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, 2026, false, $2) RETURNING id`,
            [`ahorro-multas-${randomUUID().slice(0, 8)}`, JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, ...fine10 },
                agasajo: { enabled: true, amount: 30, ...fine10 },
                loans: { enabled: true, fineType: 'none' },
            })],
        ))[0].id;
    });
    afterAll(async () => { await db.getPool().end(); });

    it('el ahorro no alcanza: el cargo queda parcial con su multa registrada', async () => {
        const ana = await member('Ana');
        await savings(ana, '2026-01');
        // Agasajo de $30 vencido: multa $3, debe $33; el ahorro ($20) paga la multa y $17 de la base.
        const agasajo = await addCharge(ana, 'agasajo', 30, '2026-03');
        const result = await suspension.settleMemberSavings(groupId, ana, AS_OF, 'admin', [agasajo], [ana]);
        expect(result.applied).toBe(20);
        expect(await charge(agasajo)).toMatchObject({ status: 'partial', paid_amount: '20.00', fine_amount: '3.00' });
        expect(await integrity()).toEqual([]);

        // Borrar la cuota parcial desde Suspensión la dejaría sin el ahorro que ya recibió: se omite.
        const deleted = await suspension.deletePendingFeesForMember(groupId, ana, [agasajo], 'admin', AS_OF);
        expect(deleted.deleted).toBe(0);
        expect(deleted.skipped.map((s) => s.id)).toEqual([agasajo]);
        expect(await charge(agasajo)).toMatchObject({ status: 'partial' });
        expect(await integrity()).toEqual([]);
    });

    it('la multa ya cobrada con un comprobante no se cobra otra vez al terminar con ahorro', async () => {
        const beto = await member('Beto');
        await savings(beto, '2026-01');
        await savings(beto, '2026-02');
        // Cuota de marzo: el 1 de abril paga $11, de los que $2 son la multa (10 % de $20).
        const marzo = await addCharge(beto, 'fee', 20, '2026-03');
        await pay(marzo, 11, '2026-04-01T15:00:00Z', 2);
        expect(await charge(marzo)).toMatchObject({ status: 'partial', paid_amount: '11.00', fine_amount: '2.00' });
        // Faltan $11 de base; su multa viva (10 % de $11 = $1.10) ya está cubierta por los $2.
        const result = await suspension.settleMemberSavings(groupId, beto, AS_OF, 'admin', [marzo], [beto]);
        expect(result.applied).toBe(11);
        expect(await charge(marzo)).toMatchObject({ status: 'paid', paid_amount: '22.00', fine_amount: '2.00' });
        expect(await integrity()).toEqual([]);
        // Deshacer devuelve el cargo tal como estaba.
        const [action] = rowsOf<{ id: string }>(await db.query(
            `SELECT id FROM member_action_log WHERE user_id = $1 AND action_type = 'settle_savings' ORDER BY performed_at DESC LIMIT 1`, [beto]));
        await suspension.undoMemberAction(action.id, 'admin');
        expect(await charge(marzo)).toMatchObject({ status: 'partial', paid_amount: '11.00', fine_amount: '2.00' });
        expect(await integrity()).toEqual([]);
    });

    it('consolidar capital deja intacta la cuota con abono y junta solo las que no tienen dinero', async () => {
        const caro = await member('Caro');
        const loanId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO loans (group_id, user_id, amount, original_amount, interest_rate, term_months, status, created_at)
             VALUES ($1, $2, 90, 90, 2, 3, 'active', '2026-05-20 15:00:00') RETURNING id`,
            [groupId, caro],
        ))[0].id;
        const junio = await addCharge(caro, 'loan_capital', 30, '2026-06', loanId);
        await addCharge(caro, 'loan_capital', 30, '2026-07', loanId);
        await pay(junio, 10, '2026-06-10T15:00:00Z');
        const result = await loans.consolidateLoanCapital(loanId, AS_OF, 'admin');
        expect(result).toMatchObject({ consolidatedCharges: 1, remainingCapital: 30 });
        expect(await charge(junio)).toMatchObject({ status: 'partial', paid_amount: '10.00', amount: '30.00' });
        expect(await integrity()).toEqual([]);
    });

    it('condonar el interés de una cuota con abono deja cobrado lo ya pagado', async () => {
        const dani = await member('Dani');
        const loanId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO loans (group_id, user_id, amount, original_amount, interest_rate, term_months, status, created_at)
             VALUES ($1, $2, 100, 100, 5, 2, 'active', '2026-05-20 15:00:00') RETURNING id`,
            [groupId, dani],
        ))[0].id;
        const interes = await addCharge(dani, 'loan_interest', 5, '2026-06', loanId);
        await pay(interes, 2, '2026-06-10T15:00:00Z');
        await loans.waiveLoanInterest(loanId, 'admin', [interes]);
        expect(await charge(interes)).toMatchObject({ status: 'paid', paid_amount: '2.00', amount: '2.00' });
        expect(await integrity()).toEqual([]);
    });
});
