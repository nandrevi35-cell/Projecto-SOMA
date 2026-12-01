import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { LoansService } from '../src/loans/loans.service';
import { LoanRequestsService } from '../src/loans/loan-requests.service';
import { NotificationQueueService } from '../src/notifications/notification-queue.service';
import { OperationalMonitorService } from '../src/notifications/operational-monitor.service';
import { ReceiptsWebhookService } from '../src/receipts/receipts-webhook.service';
import { ShadowModeService } from '../src/receipts/shadow-mode.service';
import { mkdtemp } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import { AuthService } from '../src/auth/auth.service';
import { GroupsService } from '../src/groups/groups.service';

// Flujos de pago reales contra un PostgreSQL real con TODAS las migraciones aplicadas desde
// cero (CI: job "Backend (Postgres real)"). Tras cada flujo, la verificación nocturna de
// integridad (LEDGER_INTEGRITY_SQL) debe quedar en cero: es la misma red de seguridad que
// corre en producción, aplicada aquí a cada camino de escritura.
// Sin TEST_DATABASE_URL (p. ej. `npm run test:e2e` en una PC sin Postgres) se omite.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Libro de pagos contra PostgreSQL real', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const charges = new ChargesService(db, queue, {} as any);
    let groupId: string;
    let userId: string;

    // Cuotas de $10 con multa fija de $2 al vencer.
    const config = { fees: { enabled: true, amount: 10, paymentDayOfMonth: 5, fineType: 'fixed', fineAmount: 2 } };

    beforeAll(async () => { await db.onModuleInit(); });
    afterAll(async () => { await db.getPool().end(); });

    beforeEach(async () => {
        const suffix = randomUUID().slice(0, 8);
        const cedula = String(Math.floor(1e9 + Math.random() * 9e9));
        userId = (await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ('Prueba', 'Socio', $1, $2, 'x', true) RETURNING id`,
            [cedula, `socio-${suffix}@test.local`],
        )).rows[0].id;
        groupId = (await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2026, $2) RETURNING id`,
            [`grupo-${suffix}`, JSON.stringify(config)],
        )).rows[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, userId]);
    });

    const fee = async (period: string, dueDate: string) => (await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
         VALUES ($1, $2, 'fee', 10, $3, $4, 'pending') RETURNING id`,
        [groupId, userId, dueDate, period],
    )).rows[0].id as string;
    const charge = async (id: string) => (await db.query(
        'SELECT status, paid_amount::float AS paid, fine_amount::float AS fine FROM charges WHERE id = $1', [id],
    )).rows[0];
    const pay = (items: { id: string; amount: number; fine?: number }[], paidAt: string, transactionId?: string) =>
        charges.processBatchPayment({ charges: items, notes: '', paidAt, groupId, transactionId, bankName: transactionId ? 'Banco Prueba' : undefined });
    const integrity = async () => (await db.query(LEDGER_INTEGRITY_SQL)).rows;

    it('las migraciones crean las columnas que usa el código (slug, paid_at, datos del comprobante)', async () => {
        const cols = (await db.query(
            `SELECT table_name || '.' || column_name AS c FROM information_schema.columns
             WHERE (table_name, column_name) IN (('savings_groups','slug'), ('charges','paid_at'), ('vouchers','origin_name'),
               ('vouchers','origin_account'), ('vouchers','destination_name'), ('vouchers','destination_account'), ('vouchers','raw_text'))`,
        )).rows.map((r) => r.c);
        expect(cols).toHaveLength(7);
    });

    it('pago exacto de una cuota al día: queda pagada y el libro cuadra', async () => {
        const id = await fee('2026-11', '2026-11-06T04:59:59Z');
        await pay([{ id, amount: 10 }], '2026-11-01T15:00:00Z');
        expect(await charge(id)).toEqual({ status: 'paid', paid: 10, fine: 0 });
        expect(await integrity()).toEqual([]);
    });

    it('dos abonos parciales: partial y luego paid, sin descuadre', async () => {
        const id = await fee('2026-11', '2026-11-06T04:59:59Z');
        await pay([{ id, amount: 4 }], '2026-11-01T15:00:00Z');
        expect(await charge(id)).toEqual({ status: 'partial', paid: 4, fine: 0 });
        expect(await integrity()).toEqual([]);
        await pay([{ id, amount: 6 }], '2026-11-02T15:00:00Z');
        expect(await charge(id)).toEqual({ status: 'paid', paid: 10, fine: 0 });
        expect(await integrity()).toEqual([]);
    });

    it('un comprobante repetido se rechaza sin escribir nada', async () => {
        const a = await fee('2026-11', '2026-11-06T04:59:59Z');
        const b = await fee('2026-12', '2026-12-06T04:59:59Z');
        const ref = `REF-${randomUUID()}`;
        await pay([{ id: a, amount: 10 }], '2026-11-01T15:00:00Z', ref);
        await expect(pay([{ id: b, amount: 10 }], '2026-11-01T15:00:00Z', ref)).rejects.toBeInstanceOf(ConflictException);
        expect(await charge(b)).toEqual({ status: 'pending', paid: 0, fine: 0 });
        expect(await integrity()).toEqual([]);
    });

    it('cuota vencida pagada con su multa: base y multa separadas', async () => {
        const id = await fee('2026-01', '2026-01-06T04:59:59Z');
        await pay([{ id, amount: 12, fine: 2 }], '2026-01-20T17:00:00Z');
        expect(await charge(id)).toEqual({ status: 'paid', paid: 12, fine: 2 });
        expect(await integrity()).toEqual([]);
    });

    it('borrar un comprobante que incluía multa deja el cargo limpio (sin multa fantasma)', async () => {
        const id = await fee('2026-01', '2026-01-06T04:59:59Z');
        const { voucherId } = await pay([{ id, amount: 12, fine: 2 }], '2026-01-20T17:00:00Z');
        await charges.deleteVoucherById(voucherId, 'prueba', 'admin');
        expect(await charge(id)).toEqual({ status: 'pending', paid: 0, fine: 0 });
        expect(await integrity()).toEqual([]);
    });

    it('las cuotas de capital de un préstamo suman exacto lo prestado (100 / 3, 200 / 3)', async () => {
        await db.query(
            `UPDATE savings_groups SET modules_config = modules_config || $2::jsonb WHERE id = $1`,
            [groupId, JSON.stringify({ loans: { enabled: true, interestRate: 5, paymentDayOfMonth: 15 } })],
        );
        const loans = new LoansService(db, queue);
        // Un socio por préstamo: si compartieran meses, ON CONFLICT sumaría sus cuotas en un
        // mismo cargo y los errores de redondeo (-0.01 y +0.01) se cancelarían, ocultando el bug.
        for (const [amount, expected] of [[100, [33.33, 33.33, 33.34]], [200, [66.66, 66.66, 66.68]]] as const) {
            const borrower = ((await db.query(
                `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
                 VALUES ('Prestatario', 'Prueba', $1, $2, 'x', true) RETURNING id`,
                [String(Math.floor(1e9 + Math.random() * 9e9)), `prestatario-${randomUUID().slice(0, 8)}@test.local`],
            )).rows[0] as { id: string }).id;
            await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, borrower]);
            await loans.createLoan({ groupId, userId: borrower, amount, interestRate: 5, termMonths: 3, simulatedDate: '2026-01-10T15:00:00Z' });
            const capital = ((await db.query(
                `SELECT array_agg(amount::float ORDER BY period) AS c FROM charges WHERE user_id = $1 AND type = 'loan_capital'`,
                [borrower],
            )).rows[0] as { c: number[] }).c;
            expect(capital).toEqual(expected);
        }
        expect(await integrity()).toEqual([]);
    });

    it('eliminar las cuotas de un mes solo borra cuotas sin pagos (nunca préstamos ni dinero cobrado)', async () => {
        const paid = await fee('2026-03', '2026-03-06T04:59:59Z');
        const unpaid = (await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
             VALUES ($1, $2, 'agasajo', 5, '2026-03-06T04:59:59Z', '2026-03', 'pending') RETURNING id`,
            [groupId, userId],
        )).rows[0].id as string;
        const loanCapital = (await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
             VALUES ($1, $2, 'loan_capital', 50, '2026-03-16T04:59:59Z', '2026-03', 'pending') RETURNING id`,
            [groupId, userId],
        )).rows[0].id as string;
        await pay([{ id: paid, amount: 10 }], '2026-03-01T15:00:00Z');

        expect(await charges.deleteMonthlyCharges(groupId, '2026-03')).toEqual({ deleted: 1, skipped: 1 });
        const left = (await db.query('SELECT id FROM charges WHERE group_id = $1 AND period = $2', [groupId, '2026-03'])).rows.map((r) => r.id);
        expect(left.sort()).toEqual([paid, loanCapital].sort());
        expect(left).not.toContain(unpaid);
        expect(await charge(paid)).toEqual({ status: 'paid', paid: 10, fine: 0 });
        expect(await integrity()).toEqual([]);
    });

    it('eliminar solo la cuota de un mes deja la gestión y el agasajo', async () => {
        const insert = async (type: string, amount: number) => ((await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
             VALUES ($1, $2, $3, $4, '2026-12-16T04:59:59Z', '2026-12', 'pending') RETURNING id`,
            [groupId, userId, type, amount],
        )).rows[0] as { id: string }).id;
        await insert('fee', 20);
        const admin = await insert('adminFee', 0.5);
        const gift = await insert('agasajo', 20);

        await expect(charges.deleteMonthlyCharges(groupId, '2026-12', ['loan_capital'])).rejects.toThrow('Solo se pueden eliminar');
        expect(await charges.deleteMonthlyCharges(groupId, '2026-12', ['fee'])).toEqual({ deleted: 1, skipped: 0 });
        const left = ((await db.query('SELECT id FROM charges WHERE group_id = $1 AND period = $2', [groupId, '2026-12'])).rows as { id: string }[]).map((r) => r.id);
        expect(left.sort()).toEqual([admin, gift].sort());
        expect(await integrity()).toEqual([]);
    });

    it('no se puede borrar un socio con pagos; uno sin dinero sí', async () => {
        const auth = new AuthService(db, {} as any, {} as any, {} as any, {} as any, {} as any);
        const id = await fee('2026-04', '2026-04-06T04:59:59Z');
        await pay([{ id, amount: 10 }], '2026-04-01T15:00:00Z');
        await expect(auth.deleteUser(userId)).rejects.toBeInstanceOf(ConflictException);
        await expect(auth.bulkDeleteUsers([userId])).rejects.toBeInstanceOf(ConflictException);
        expect(await charge(id)).toEqual({ status: 'paid', paid: 10, fine: 0 });

        const idle = ((await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ('Sin', 'Pagos', $1, $2, 'x', true) RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `sinpagos-${randomUUID().slice(0, 8)}@test.local`],
        )).rows[0] as { id: string }).id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, idle]);
        await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
             VALUES ($1, $2, 'fee', 10, '2026-04-06T04:59:59Z', '2026-04', 'pending')`,
            [groupId, idle],
        );
        await expect(auth.bulkDeleteUsers([idle])).resolves.toMatchObject({ success: true, count: 1 });
        expect(await integrity()).toEqual([]);
    });

    it('no se puede dar un préstamo con cuotas en los mismos meses que otro (ni en paralelo)', async () => {
        await db.query(
            `UPDATE savings_groups SET modules_config = modules_config || $2::jsonb WHERE id = $1`,
            [groupId, JSON.stringify({ loans: { enabled: true, interestRate: 5, paymentDayOfMonth: 15 } })],
        );
        const loans = new LoansService(db, queue);
        const loan = (simulatedDate: string, termMonths: number) =>
            loans.createLoan({ groupId, userId, amount: 100, interestRate: 5, termMonths, simulatedDate });
        // Dos pedidos simultáneos para los mismos meses: solo uno debe quedar.
        const results = await Promise.allSettled([loan('2026-01-10T15:00:00Z', 2), loan('2026-01-10T15:00:00Z', 2)]);
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        await expect(loan('2026-02-10T15:00:00Z', 2)).rejects.toThrow(/ya tiene cuotas de otro préstamo en 2026-03/);
        // Después de la última cuota (Feb-Mar) sí se puede.
        await expect(loan('2026-03-10T15:00:00Z', 1)).resolves.toMatchObject({ success: true });
        const merged = (await db.query(
            `SELECT count(*)::int AS n FROM charges WHERE user_id = $1 AND notes LIKE '% | %'`, [userId],
        )).rows[0] as { n: number };
        expect(merged.n).toBe(0);
        expect(await integrity()).toEqual([]);
    });

    it('un préstamo, un socio o un grupo con dinero cobrado no se pueden borrar', async () => {
        await db.query(
            `UPDATE savings_groups SET modules_config = modules_config || $2::jsonb WHERE id = $1`,
            [groupId, JSON.stringify({ loans: { enabled: true, interestRate: 5, paymentDayOfMonth: 15 } })],
        );
        const loans = new LoansService(db, queue);
        const groups = new GroupsService(db, {} as never, charges);
        const { loanId } = (await loans.createLoan({ groupId, userId, amount: 100, interestRate: 5, termMonths: 2, simulatedDate: '2026-05-10T15:00:00Z' })) as { loanId: string };
        const capital = ((await db.query(
            `SELECT id FROM charges WHERE loan_id = $1 AND type = 'loan_capital' ORDER BY period LIMIT 1`, [loanId],
        )).rows[0] as { id: string }).id;
        await pay([{ id: capital, amount: 50 }], '2026-06-01T15:00:00Z');

        // Antes: el borrado arrastraba en cascada el pago y dejaba el comprobante sin asignar.
        await expect(loans.deleteLoan(loanId)).rejects.toBeInstanceOf(ConflictException);
        await expect(groups.removeMember(groupId, userId)).rejects.toBeInstanceOf(ConflictException);
        await expect(groups.deleteGroup(groupId)).rejects.toBeInstanceOf(ConflictException);
        expect(await charge(capital)).toEqual({ status: 'paid', paid: 50, fine: 0 });
        expect(await integrity()).toEqual([]);

        // Registrado por error, sin pagos: sí se elimina con sus cuotas.
        const other = ((await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ('Sin', 'Pagos', $1, $2, 'x', true) RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `error-${randomUUID().slice(0, 8)}@test.local`],
        )).rows[0] as { id: string }).id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, other]);
        const mistake = (await loans.createLoan({ groupId, userId: other, amount: 40, interestRate: 5, termMonths: 1, simulatedDate: '2026-05-10T15:00:00Z' })) as { loanId: string };
        await expect(loans.deleteLoan(mistake.loanId)).resolves.toEqual({ success: true });
        await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
             VALUES ($1, $2, 'fee', 10, '2026-06-06T04:59:59Z', '2026-06', 'pending')`,
            [groupId, other],
        );
        await expect(groups.removeMember(groupId, other)).resolves.toEqual({ success: true, removedCharges: 1 });
        expect((await db.query('SELECT count(*)::int AS n FROM charges WHERE user_id = $1', [other])).rows[0]).toEqual({ n: 0 });
        expect(await integrity()).toEqual([]);
    });

    it('recuperar una salida de caja dos veces a la vez registra un solo abono, en centavos', async () => {
        const groups = new GroupsService(db, {} as never, charges);
        const move = ((await db.query(
            `INSERT INTO liquidity_movements (group_id, type, amount, description, period) VALUES ($1, 'out', 0.3, 'Prueba', '2026-06') RETURNING id`,
            [groupId],
        )).rows[0] as { id: string }).id;
        await groups.payLiquidityMovement(move, 0.1);
        await Promise.all([groups.payLiquidityMovement(move, 0.2), groups.payLiquidityMovement(move, 0.2)]);
        const rows = (await db.query(
            `SELECT m.paid_amount::float AS paid, array_agg(p.amount::float ORDER BY p.amount) AS parts
               FROM liquidity_movements m JOIN liquidity_movement_payments p ON p.movement_id = m.id
              WHERE m.id = $1 GROUP BY m.paid_amount`, [move],
        )).rows[0] as { paid: number; parts: number[] };
        expect(rows).toEqual({ paid: 0.3, parts: [0.1, 0.2] });
    });

    it('las cuotas de un préstamo no pasan de diciembre: el grupo dura un solo año', async () => {
        await db.query(
            `UPDATE savings_groups SET modules_config = modules_config || $2::jsonb WHERE id = $1`,
            [groupId, JSON.stringify({ loans: { enabled: true, interestRate: 5, paymentDayOfMonth: 15 } })],
        );
        const loans = new LoansService(db, queue);
        const loan = (simulatedDate: string, termMonths: number) =>
            loans.createLoan({ groupId, userId, amount: 100, interestRate: 5, termMonths, simulatedDate });
        await expect(loan('2026-11-10T15:00:00Z', 2)).rejects.toThrow(/terminar en diciembre de 2026.*2027-01/);
        await expect(loan('2026-12-10T15:00:00Z', 1)).rejects.toThrow(/ya no quedan meses/);
        const { loanId } = (await loan('2026-11-10T15:00:00Z', 1)) as { loanId: string };
        await expect(loans.restructureLoan(loanId, 3)).rejects.toThrow(/terminar en diciembre/);

        // Interés cobrado con el capital pendiente: reestructurar sumaría la cuota nueva al cargo pagado.
        const early = (await loan('2026-01-10T15:00:00Z', 3)) as { loanId: string };
        const interest = ((await db.query(
            `SELECT id, amount::float AS amount FROM charges WHERE loan_id = $1 AND type = 'loan_interest' AND period = '2026-02'`, [early.loanId],
        )).rows[0] as { id: string; amount: number });
        await pay([{ id: interest.id, amount: interest.amount }], '2026-02-01T15:00:00Z');
        await expect(loans.restructureLoan(early.loanId, 5)).rejects.toThrow(/pagadas o condonadas en 2026-02/);
        expect(await integrity()).toEqual([]);
        expect((await db.query(`SELECT count(*)::int AS n FROM charges WHERE user_id = $1 AND period > '2026-12'`, [userId])).rows[0]).toEqual({ n: 0 });
    });

    it('una solicitud de préstamo aprobada crea un solo préstamo (ni con dos clics a la vez) y el libro cuadra', async () => {
        await db.query(
            `UPDATE savings_groups SET modules_config = modules_config || $2::jsonb WHERE id = $1`,
            [groupId, JSON.stringify({ loans: { enabled: true, interestRate: 5, paymentDayOfMonth: 15, maxAmount: 500 } })],
        );
        const loans = new LoansService(db, queue);
        const time = { now: () => new Date('2026-03-10T15:00:00Z') } as never;
        const requests = new LoanRequestsService(db, loans, time, queue);

        const { id } = await requests.create(userId, { groupId, amount: 150, termMonths: 3, reason: 'Arreglo' });
        await expect(requests.create(userId, { groupId, amount: 50, termMonths: 1 })).rejects.toThrow(/solicitud pendiente/);
        expect((await requests.getMine(userId, groupId)).eligibility).toMatchObject({ canRequest: false, maxTerm: 9 });

        const results = await Promise.allSettled([requests.approve(id, 'admin', {}), requests.approve(id, 'admin', {})]);
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
        expect(failed.reason).toBeInstanceOf(ConflictException);
        await expect(requests.reject(id, 'admin', 'Tarde')).rejects.toBeInstanceOf(ConflictException);

        const saved = (await db.query(
            `SELECT r.status, r.approved_amount::float AS amount, r.approved_term_months AS term, l.amount::float AS loan_amount,
                    (SELECT array_agg(c.period ORDER BY c.period) FROM charges c WHERE c.loan_id = l.id AND c.type = 'loan_capital') AS periods
               FROM loan_requests r JOIN loans l ON l.id = r.loan_id WHERE r.id = $1`, [id],
        )).rows[0] as Record<string, unknown>;
        expect(saved).toEqual({ status: 'approved', amount: 150, term: 3, loan_amount: 150, periods: ['2026-04', '2026-05', '2026-06'] });
        expect((await db.query('SELECT count(*)::int AS n FROM loans WHERE user_id = $1', [userId])).rows[0]).toEqual({ n: 1 });

        // Con el préstamo vigente, una solicitud nueva solo puede ir después de su última cuota.
        expect((await requests.getMine(userId, groupId)).eligibility).toMatchObject({ canRequest: false, maxTerm: 0 });

        const first = (await db.query(
            `SELECT id, amount::float AS amount FROM charges WHERE user_id = $1 AND period = '2026-04' AND type IN ('loan_capital', 'loan_interest')`, [userId],
        )).rows as Array<{ id: string; amount: number }>;
        await pay(first, '2026-04-01T15:00:00Z');
        expect(await integrity()).toEqual([]);

        // Ajustada al aprobar: queda registrado lo pedido y lo aprobado. Un socio suspendido no puede pedir.
        const other = ((await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ('Otra', 'Socia', $1, $2, 'x', true) RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `solicitud-${randomUUID().slice(0, 8)}@test.local`],
        )).rows[0] as { id: string }).id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, other]);
        const adjusted = await requests.create(other, { groupId, amount: 300, termMonths: 6 });
        await expect(requests.approve(adjusted.id, 'admin', { amount: 200, termMonths: 2 })).resolves.toMatchObject({ adjusted: true });
        expect((await db.query(
            `SELECT amount::float AS asked, approved_amount::float AS given FROM loan_requests WHERE id = $1`, [adjusted.id],
        )).rows[0]).toEqual({ asked: 300, given: 200 });
        await db.query(`UPDATE group_members SET status = 'suspended' WHERE group_id = $1 AND user_id = $2`, [groupId, other]);
        await expect(requests.create(other, { groupId, amount: 50, termMonths: 1 })).rejects.toThrow(/suspendida/);
        expect(await integrity()).toEqual([]);
    });

    it('la confirmación de un pago por WhatsApp informa lo pagado y el saldo con la multa vigente', async () => {
        await db.query(`UPDATE users SET telefono = '0999000111' WHERE id = $1`, [userId]);
        const overdue = await fee('2026-01', '2026-01-06T04:59:59Z'); // vencida: multa fija de $2
        const current = await fee('2026-10', '2026-11-06T04:59:59Z');
        const intakeId = ((await db.query(
            `INSERT INTO whatsapp_receipt_intakes (message_id, phone, image_path) VALUES ($1, '593999000111', '/tmp/x.jpg') RETURNING id`,
            [`msg-${randomUUID()}`],
        )).rows[0] as { id: string }).id;
        await db.query(
            `INSERT INTO shadow_voucher_decisions (intake_id, phone_match_count, matched_user_id, matched_group_id) VALUES ($1, 1, $2, $3)`,
            [intakeId, userId, groupId],
        );
        (queue.enqueue as jest.Mock).mockClear();
        const { voucherId } = await charges.processBatchPayment({
            // Fecha fija antes del vencimiento: con la fecha real, la cuota "al día" queda atrasada pasado el 6 de noviembre de 2026.
            charges: [{ id: current, amount: 10 }], notes: '', paidAt: '2026-11-01T15:00:00Z', groupId,
            transactionId: `REF-${randomUUID().slice(0, 8)}`, bankName: 'Banco Prueba', intakeId,
        });
        await charges.notifyReceiptStatus(intakeId, groupId, voucherId);

        const sent = (queue.enqueue as jest.Mock).mock.calls.map((call) => call[1] as string);
        expect(sent.length).toBeGreaterThan(0);
        const text = sent[sent.length - 1];
        expect(text).toContain('Registramos un pago de *$10.00*');
        expect(text).toContain('Número de comprobante: REF-');
        // Queda la cuota de enero ($10) más su multa vigente ($2).
        expect(text).toContain('Todavía te queda por pagar hasta este mes: $12.00.');
        expect(text).toContain('Incluye $2.00 de multas por atraso.');
        expect(await charge(overdue)).toEqual({ status: 'pending', paid: 0, fine: 0 });
        expect(await integrity()).toEqual([]);
    });

    it('borrar el segundo de dos comprobantes deja el primero intacto', async () => {
        const id = await fee('2026-01', '2026-01-06T04:59:59Z');
        await pay([{ id, amount: 4, fine: 2 }], '2026-01-20T17:00:00Z');
        const { voucherId } = await pay([{ id, amount: 8 }], '2026-01-21T17:00:00Z');
        await charges.deleteVoucherById(voucherId, 'prueba', 'admin');
        expect(await charge(id)).toEqual({ status: 'partial', paid: 4, fine: 2 });
        expect(await integrity()).toEqual([]);
    });

    // La misma foto enviada dos veces crea dos intakes; registrar uno a mano dejaba el otro
    // "sin resolver" y la alerta semanal lo reportaba (caso real, 2026-11-04).
    describe('comprobante de WhatsApp enviado dos veces', () => {
        const intake = async (transactionId: string, receivedAt = '2026-11-04T21:03:37Z') => {
            const id = ((await db.query(
                `INSERT INTO whatsapp_receipt_intakes (message_id, phone, image_path, received_at, processed_at)
                 VALUES ($1, '593999000111', '/tmp/x.jpg', $2, $2) RETURNING id`,
                [`msg-${randomUUID()}`, receivedAt],
            )).rows[0] as { id: string }).id;
            await db.query(
                `INSERT INTO shadow_voucher_decisions (intake_id, phone_match_count, matched_user_id, matched_group_id,
                   parsed_transaction_id, parsed_bank_name, parsed_amount)
                 VALUES ($1, 1, $2, $3, $4, 'Banco Prueba', 10)`,
                [id, userId, groupId, transactionId],
            );
            return id;
        };
        const state = async (id: string) => (await db.query(
            'SELECT voucher_id, dismissed_by FROM whatsapp_receipt_intakes WHERE id = $1', [id],
        )).rows[0] as { voucher_id: string | null; dismissed_by: string | null };

        it('registrar una copia descarta la otra como duplicada y no toca otros comprobantes', async () => {
            const ref = `REF-${randomUUID().slice(0, 8)}`;
            const first = await intake(ref);
            const twin = await intake(ref);
            const other = await intake(`REF-${randomUUID().slice(0, 8)}`);
            const id = await fee('2026-11', '2026-11-06T04:59:59Z');
            const { voucherId } = await charges.processBatchPayment({
                charges: [{ id, amount: 10 }], notes: '', paidAt: '2026-11-04T22:00:00Z', groupId,
                transactionId: ref, bankName: 'Banco Prueba', intakeId: first,
            });
            expect(await state(first)).toEqual({ voucher_id: voucherId, dismissed_by: null });
            expect(await state(twin)).toEqual({ voucher_id: null, dismissed_by: 'auto' });
            expect(await state(other)).toEqual({ voucher_id: null, dismissed_by: null });
            expect(await integrity()).toEqual([]);
        });

        it('la alerta de comprobantes sin resolver ignora una copia ya registrada', async () => {
            const ref = `REF-${randomUUID().slice(0, 8)}`;
            const id = await fee('2026-11', '2026-11-06T04:59:59Z');
            await pay([{ id, amount: 10 }], '2026-11-04T22:00:00Z', ref);
            // Copia que quedó suelta antes de este arreglo (como la de producción), y uno
            // realmente pendiente como control.
            const twin = await intake(ref, '2026-01-01T15:00:00Z');
            const pending = await intake(`REF-${randomUUID().slice(0, 8)}`, '2026-01-01T15:00:00Z');
            // La base es compartida con otros casos: se mira qué comprobantes selecciona la
            // alerta, no si avisó.
            let selected: string[] = [];
            const spy = {
                query: async (sql: string, params?: unknown[]) => {
                    const result = await db.query(sql, params);
                    if (sql.includes('FROM whatsapp_receipt_intakes i')) selected = result.rows.map((r: { id: string }) => r.id);
                    return result;
                },
            } as unknown as DatabaseService;
            const alerts = { enqueue: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
            await new OperationalMonitorService(spy, alerts).staleReceipts();
            expect(selected).toContain(pending);
            expect(selected).not.toContain(twin);
        });

        it('la misma foto recibida dos veces a la vez crea un solo comprobante', async () => {
            const previous = process.env.RECEIPTS_STORAGE_PATH;
            process.env.RECEIPTS_STORAGE_PATH = await mkdtemp(join(tmpdir(), 'soma-receipts-'));
            try {
                const processIntake = jest.fn().mockResolvedValue(undefined);
                const webhook = new ReceiptsWebhookService(db, { processIntake } as unknown as ShadowModeService);
                const phone = `5939${String(Math.floor(1e7 + Math.random() * 9e7))}`;
                const imageBase64 = Buffer.from(`foto-${randomUUID()}`).toString('base64');
                const send = () => webhook.ingest({ messageId: `msg-${randomUUID()}`, phone, imageBase64, mimetype: 'image/jpeg' });
                const [a, b] = await Promise.all([send(), send()]);
                expect(a.intakeId).toBe(b.intakeId);
                expect([a.deduped, b.deduped].sort()).toEqual([false, true]);
                expect(processIntake).toHaveBeenCalledTimes(1);
                const { rows } = await db.query('SELECT count(*)::int AS n FROM whatsapp_receipt_intakes WHERE phone = $1', [phone]);
                expect(rows).toEqual([{ n: 1 }]);
            } finally {
                process.env.RECEIPTS_STORAGE_PATH = previous;
            }
        });
    });
});
