import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesReportsService } from '../src/charges/charges-reports.service';
import { AnnualCloseoutService } from '../src/charges/annual-closeout.service';
import { LoansService } from '../src/loans/loans.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import { loadGroupCash, rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';

// Fondo del cierre (docs/fondo-del-cierre.md) contra PostgreSQL real: al aprobar, lo que le toca a
// cada socio es su fondo; se descuenta para pagar valores pendientes (suyos o de otra persona)
// sin mover la caja, y «Ya le transferí» entrega el resto y avisa contando lo descontado.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Fondo del cierre (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const capital = new CapitalBooksService(db);
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService, capital);
    const loans = new LoansService(db, queue, capital);
    const reports = new ChargesReportsService(db, capital);
    const closeout = new AnnualCloseoutService(db, reports, queue, capital, charges);
    // Un año ya terminado: el cierre se puede aprobar en cualquier fecha.
    const year = new Date().getFullYear() - 1;
    let groupId: string;
    const ids = { Ana: '', Beto: '' };
    let betoCharges: Array<{ id: string; type: string; period: string }> = [];

    const integrity = async () => rowsOf<{ rule: string }>(await db.query(LEDGER_INTEGRITY_SQL));
    const cash = async () => (await loadGroupCash(db, groupId)).cash;
    const member = async (userId: string) => (await closeout.getPreview(groupId, year)).members.find((m) => m.userId === userId)!;
    const pending = async (chargeIds: string[]) => rowsOf<{ paid: number }>(await db.query(
        'SELECT COALESCE(SUM(paid_amount), 0)::float AS paid FROM charges WHERE id = ANY($1::uuid[])', [chargeIds]))[0].paid;

    beforeAll(async () => {
        await db.onModuleInit();
        const suffix = randomUUID().slice(0, 8);
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config) VALUES ($1, $1, $2, false, $3) RETURNING id`,
            [`fondo-${suffix}`, year, JSON.stringify({
                fees: { enabled: true, amount: 50, paymentDayOfMonth: 15, fineType: 'none' },
                loans: { enabled: true, interestRate: 2, paymentDayOfMonth: 15, fineType: 'none' },
            })],
        ))[0].id;
        for (const name of Object.keys(ids) as Array<keyof typeof ids>) {
            ids[name] = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
                 VALUES ($1, 'Fondo', $2, $3, 'x', true, $4) RETURNING id`,
                [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${suffix}@test.local`,
                    `09${String(Math.floor(1e7 + Math.random() * 9e7))}`],
            ))[0].id;
            await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ids[name]]);
            for (const month of ['01', '02', '03']) {
                const charge = rowsOf<{ id: string }>(await db.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
                     VALUES ($1, $2, 'fee', 50, $3, $4, 'pending') RETURNING id`,
                    [groupId, ids[name], `${year}-${month}-16T04:59:59Z`, `${year}-${month}`],
                ))[0].id;
                await charges.processBatchPayment({ charges: [{ id: charge, amount: 50 }], notes: '', paidAt: `${year}-${month}-05T15:00:00Z`, groupId });
            }
        }
        // Beto debe su préstamo entero (noviembre y diciembre): sin interés cobrado, nada que repartir.
        const loan = await loans.createLoan({ groupId, userId: ids.Beto, amount: 100, interestRate: 2, termMonths: 2, simulatedDate: `${year}-10-10T15:00:00Z` });
        betoCharges = rowsOf<{ id: string; type: string; period: string }>(await db.query(
            'SELECT id, type, period FROM charges WHERE loan_id = $1 ORDER BY period, type', [loan.loanId]));
        await closeout.freeze(groupId, year, 'admin');
        expect(await integrity()).toEqual([]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('lista los valores que se pueden pagar: el préstamo sí, las cuotas no', async () => {
        const list = await closeout.fundCharges(groupId, year, ids.Beto);
        expect(list.charges.map((c) => c.type).sort()).toEqual(['loan_capital', 'loan_capital', 'loan_interest', 'loan_interest']);
        expect(list.owed).toBe(104);
    });

    it('Ana paga con su fondo valores de Beto: la caja no cambia y su fondo baja', async () => {
        const novIds = betoCharges.filter((c) => c.period === `${year}-11`).map((c) => c.id);
        const before = await cash();
        const preview = await closeout.fundDebit(groupId, year, { userId: ids.Ana, beneficiaryUserId: ids.Beto, chargeIds: novIds, preview: true, idempotencyKey: randomUUID() }, 'admin');
        expect(preview).toMatchObject({ preview: true, available: 150, total: 52, remainingAfter: 98 });
        expect(await pending(novIds)).toBe(0);

        const done = await closeout.fundDebit(groupId, year, { userId: ids.Ana, beneficiaryUserId: ids.Beto, chargeIds: novIds, idempotencyKey: randomUUID() }, 'admin');
        expect(done).toMatchObject({ total: 52 });
        expect(await pending(novIds)).toBe(52);
        expect(await cash()).toBeCloseTo(before, 2);
        expect(await integrity()).toEqual([]);
        expect(await member(ids.Ana)).toMatchObject({ entitlement: 150, fundDebited: 52, remaining: 98 });
        // Avisos (decisión del usuario 18 dic 2026): a Ana, cuánto se tomó de su cierre y cuánto le queda;
        // a Beto, su pago. Salen solos después del COMMIT; pedirlos otra vez no duplica.
        const payoutId = (done as { id: string }).id;
        const logs = async () => rowsOf<{ receipt_key: string; message: string }>(await db.query(
            `SELECT receipt_key, message FROM notification_logs WHERE receipt_key LIKE $1 ORDER BY receipt_key`, [`fund-debit:${payoutId}:%`]));
        for (let i = 0; i < 50 && (await logs()).length < 2; i++) await new Promise((r) => setTimeout(r, 100));
        const sent = await logs();
        expect(sent).toHaveLength(2);
        expect(sent.find((l) => l.receipt_key.includes(':owner:'))!.message).toContain('Te queda por recibir: *$98.00*');
        expect(sent.find((l) => l.receipt_key.includes(':beneficiary:'))!.message).toContain('se pagaron *$52.00* de tus valores pendientes');
        expect(await closeout.notifyFundDebit(groupId, year, payoutId)).toEqual({ queued: 0 });
        // El comprobante interno no se borra desde el historial: se revierte el descuento.
        await expect(charges.deleteVoucherById((done as { voucherId: string }).voucherId, 'prueba', 'admin')).rejects.toThrow('fondo del cierre');
    });

    it('«Ya le transferí»: Beto paga su diciembre con su fondo y el aviso cuenta lo descontado', async () => {
        const decInterest = betoCharges.find((c) => c.period === `${year}-12` && c.type === 'loan_interest')!.id;
        await closeout.fundDebit(groupId, year, { userId: ids.Beto, chargeIds: [decInterest], idempotencyKey: randomUUID() }, 'admin');
        const beto = await member(ids.Beto);
        expect(beto).toMatchObject({ fundDebited: 2, remaining: 148 });
        await closeout.recordPayout(groupId, year, {
            userId: ids.Beto, amount: 148, paidAt: new Date().toISOString(), method: 'transfer', reference: '',
            idempotencyKey: randomUUID(), debtReviewed: true,
        }, 'admin');
        const [log] = rowsOf<{ message: string; status: string }>(await db.query(
            `SELECT n.message, n.status FROM notification_logs n JOIN annual_closeout_payouts p ON p.id = n.closeout_payout_id
              WHERE p.user_id = $1 AND p.method = 'transfer'`, [ids.Beto]));
        expect(log.message).toContain('se pagaron $2.00 en valores pendientes');
        expect(log.message).toContain('*Te transferimos $148.00*');
        expect(log.message).not.toContain('Comprobante adjunto');
        expect(log.message).toContain('✅ Con esto recibiste todo lo que te corresponde.');
        expect(enqueue).toHaveBeenCalled();
        expect((await member(ids.Beto)).remaining).toBe(0);
        expect(await integrity()).toEqual([]);
    });

    it('revertir el descuento reabre los valores y devuelve el dinero al fondo', async () => {
        const novIds = betoCharges.filter((c) => c.period === `${year}-11`).map((c) => c.id);
        const fund = (await closeout.getPreview(groupId, year)).payouts.find((p) => p.method === 'fund' && p.userId === ids.Ana && !p.reversedAt)!;
        expect(fund.beneficiaryName).toContain('Beto');
        expect(fund.fundItems.reduce((s, i) => s + i.amount, 0)).toBe(52);
        const before = await cash();
        await closeout.reversePayout(groupId, year, fund.id, 'Se registró por error', true, 'admin');
        expect(await pending(novIds)).toBe(0);
        expect(await member(ids.Ana)).toMatchObject({ fundDebited: 0, remaining: 150 });
        expect(await cash()).toBeCloseTo(before, 2);
        expect(await integrity()).toEqual([]);
    });
});
