import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { ChargesReportsService } from '../src/charges/charges-reports.service';
import { CashStatementService } from '../src/charges/cash-statement.service';
import { LoansService } from '../src/loans/loans.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import { LoanSuggestionsService } from '../src/loan-suggestions/loan-suggestions.service';
import { LoanSuggestionNotifierService } from '../src/loan-suggestions/loan-suggestion-notifier.service';
import { LoanOffersService } from '../src/loan-suggestions/loan-offers.service';
import { LoanRequestsService } from '../src/loans/loan-requests.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';
import { rowsOf } from '../src/capital/group-cash';
import { toCents } from '../src/common/money';

// Sugerencias de préstamo (docs/sugerencias-de-prestamo.md) contra PostgreSQL real: el interés
// atribuido que se proyecta con los préstamos vigentes es el MISMO que da el cierre cuando esos
// préstamos terminan de pagarse; a quien no llega se le sugiere un préstamo que cabe en la caja;
// el socio solo ve lo suyo y el aviso en prueba llega una sola vez a la administración.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Sugerencias de préstamo contra PostgreSQL real', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const capital = new CapitalBooksService(db);
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService, capital);
    const loans = new LoansService(db, queue, capital);
    const reports = new ChargesReportsService(db, capital);
    const statement = new CashStatementService(db);
    // Reloj del negocio: 20 de abril de 2027.
    const time = { now: () => new Date('2027-04-20T15:00:00Z') } as unknown as TimeService;
    const service = new LoanSuggestionsService(db, time, reports, capital, statement);
    const loanRequests = new LoanRequestsService(db, loans, time, queue);
    const offers = new LoanOffersService(db, service, loanRequests, queue);
    const phones: Record<string, string> = {};

    let groupId: string;
    const ids = { Ana: '', Beto: '', Carla: '' };
    let betoLoan = '';

    const pay = async (chargeId: string, amount: number, paidAt: string) =>
        charges.processBatchPayment({ charges: [{ id: chargeId, amount }], notes: '', paidAt, groupId });
    const newCharge = async (userId: string, type: string, amount: number, period: string, due: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
        [groupId, userId, type, amount, due, period],
    ))[0].id;

    beforeAll(async () => {
        await db.onModuleInit();
        const suffix = randomUUID().slice(0, 8);
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, capital_books, modules_config, annual_rules)
             VALUES ($1, $1, 2027, true, $2, $3) RETURNING id`,
            [`sugerencias-${suffix}`, JSON.stringify({
                fees: { enabled: true, amount: 20, paymentDayOfMonth: 12, fineType: 'none' },
                loans: { enabled: true, interestRate: 5, maxAmount: 500, paymentDayOfMonth: 12, fineType: 'none' },
            }), JSON.stringify({ thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50, rewardPercent: 0 })],
        ))[0].id;
        for (const name of Object.keys(ids) as Array<keyof typeof ids>) {
            ids[name] = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
                 VALUES ($1, 'Prueba', $2, $3, 'x', true, $4) RETURNING id`,
                [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${suffix}@test.local`, `09${String(Math.floor(1e7 + Math.random() * 9e7))}`],
            ))[0].id;
            await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ids[name]]);
            phones[name] = rowsOf<{ telefono: string }>(await db.query('SELECT telefono FROM users WHERE id = $1', [ids[name]]))[0].telefono;
            for (const month of ['01', '02', '03']) {
                await pay(await newCharge(ids[name], 'fee', 20, `2027-${month}`, `2027-${month}-13T04:59:59Z`), 20, `2027-${month}-05T15:00:00Z`);
            }
        }
        // Beto: $120 a 2 meses al 5 % → $6 de interés al mes, financiado por los tres.
        const beto = await loans.createLoan({ groupId, userId: ids.Beto, amount: 120, interestRate: 5, termMonths: 2, simulatedDate: '2027-04-10T15:00:00Z' });
        betoLoan = beto.loanId;
    });
    afterAll(async () => { await db.getPool().end(); });

    it('a quien no llega le sugiere un préstamo; quien ya llega no recibe nada', async () => {
        const view = await service.getGroupView(groupId);
        expect(view.available).toBe(true);
        expect(view.monthIndex).toBe(3);
        const by = new Map(view.members.map((m) => [m.userId, m]));
        expect(by.get(ids.Beto)!.reaches).toBe(true);
        for (const name of ['Ana', 'Carla'] as const) {
            const m = by.get(ids[name])!;
            expect(m.reaches).toBe(false);
            expect(m.fullName).toBe(`Prueba - ${name}`);
            expect(m.suggested).toBe(true);
            // Abril: puede pedir de mayo a diciembre.
            expect(m.options[0].termMonths).toBe(8);
            expect(m.options[0].interest).toBeGreaterThanOrEqual(m.gap);
        }
        expect(view.totals.suggestedAmount).toBeLessThanOrEqual(view.totals.lendableNow);
        expect(view.cash.length).toBe(12);
        expect(view.cash[3].kind).toBe('today');
    });

    it('el atribuido proyectado es el que da el cierre al terminar de pagarse el préstamo', async () => {
        const projection = await service.project(await service.findGroup(groupId), time.now());
        // Nadie prestó de enero a marzo: no hay ritmo, la proyección es solo el préstamo vigente.
        expect(projection.pace?.amountCents).toBe(0);
        const before = projection.result!.baseAttributionCents;

        const installments = rowsOf<{ id: string; amount: number }>(await db.query(
            `SELECT id, amount::float AS amount FROM charges WHERE loan_id = $1 ORDER BY period, type`, [betoLoan]));
        for (const c of installments) await pay(c.id, c.amount, '2027-06-01T15:00:00Z');
        const dist = await reports.getInterestDistribution(groupId, 2027);
        const rows = dist.current.distribution as Array<{ userId: string; attributedInterest: number }>;
        const closed = Object.fromEntries(rows.map((m) => [m.userId, toCents(m.attributedInterest)]));
        expect(Object.values(closed).reduce((s, v) => s + v, 0)).toBe(1200);
        for (const id of Object.values(ids)) expect(before[id]).toBe(closed[id]);
        // Con las sugerencias de Ana y Carla, la meta de todos sube.
        for (const m of projection.result!.members) expect(m.attributedCents).toBeGreaterThanOrEqual(closed[m.userId]);
    });

    it('el socio solo ve lo suyo', async () => {
        const mine = await service.getMemberView(ids.Ana, groupId);
        expect(mine.member?.userId).toBe(ids.Ana);
        expect(JSON.stringify(mine)).not.toContain(ids.Carla);
        expect(mine).not.toHaveProperty('cash');
        await expect(service.getMemberView(randomUUID(), groupId)).rejects.toThrow('No perteneces a este grupo');
    });

    const offersOf = async (mode: string) => rowsOf<{ user_id: string; status: string; loan_request_id: string | null }>(await db.query(
        `SELECT user_id, status, loan_request_id FROM loan_suggestion_offers WHERE group_id = $1 AND mode = $2 ORDER BY asked_at`, [groupId, mode]));

    it('en prueba: pregunta a uno, espera, y pasa al siguiente con un NO o cuando vence el plazo', async () => {
        process.env.ADMIN_WHATSAPP_PHONE = '0990000000';
        await service.setConfig(groupId, { enabled: true, test: true }, 'admin');
        // La ronda espera a que salgan los mensajes privados del grupo (privateMessagesDone): la
        // cola de la prueba no envía nada, así que los avisos anteriores (plan del préstamo de
        // Beto, confirmaciones) se dan por enviados, como pasaría en producción.
        await db.query(`UPDATE notification_logs SET status = 'sent' WHERE group_id = $1 AND status = 'queued'`, [groupId]);
        const notifier = new LoanSuggestionNotifierService(db, offers);
        // 13 de mayo, 10:00 de Ecuador: la ronda de mayo empieza el día siguiente al pago del 12.
        const now = new Date('2027-05-13T15:00:00Z');
        enqueue.mockClear();
        expect(await notifier.runAll(now)).toBe(1);
        expect(String((enqueue.mock.calls[0] as unknown[])[1])).toContain('Prueba: a Prueba - ');
        // Mientras la pregunta está abierta no se le pregunta a nadie más.
        expect(await notifier.runAll(new Date('2027-05-13T16:00:00Z'))).toBe(0);
        // Nadie responde: al día siguiente vence y se le pregunta al otro.
        expect(await notifier.runAll(new Date('2027-05-14T16:00:00Z'))).toBe(1);
        let rows = await offersOf('test');
        expect(rows.map((r) => r.status)).toEqual(['expired', 'asked']);
        expect(new Set(rows.map((r) => r.user_id)).size).toBe(2);
        // La administración responde NO desde su teléfono: se cierra sin registrar nada.
        expect(await offers.tryAnswer('+593990000000', 'No gracias', null, new Date('2027-05-14T17:00:00Z'))).toBe(true);
        rows = await offersOf('test');
        expect(rows[1].status).toBe('declined');
        // Beto ya llega y Ana y Carla ya fueron preguntadas en mayo: no queda nadie en la ronda.
        expect(await notifier.runAll(new Date('2027-05-14T18:00:00Z'))).toBe(0);
        // Un texto cualquiera no es una respuesta.
        expect(await offers.tryAnswer('0990000000', 'Buenas, mando el comprobante de la cuota', null)).toBe(false);
    });

    it('en real: el socio responde 1 y se registra la solicitud de siempre', async () => {
        await service.setConfig(groupId, { enabled: true, test: false }, 'admin');
        await db.query(`UPDATE notification_logs SET status = 'sent' WHERE group_id = $1 AND status = 'queued' AND COALESCE(receipt_key, '') NOT LIKE 'loan-offer:%'`, [groupId]);
        const notifier = new LoanSuggestionNotifierService(db, offers);
        expect(await notifier.runAll(new Date('2027-05-15T15:00:00Z'))).toBe(1);
        const [open] = await offersOf('live');
        const name = (Object.keys(ids) as Array<keyof typeof ids>).find((n) => ids[n] === open.user_id)!;
        expect(['Ana', 'Carla']).toContain(name);
        // Responde el otro socio: no es su pregunta.
        const other = name === 'Ana' ? 'Carla' : 'Ana';
        expect(await offers.tryAnswer(phones[other], '1', null, new Date('2027-05-15T16:00:00Z'))).toBe(false);
        expect(await offers.tryAnswer(phones[name], '1', null, new Date('2027-05-15T16:00:00Z'))).toBe(true);
        const [answered] = await offersOf('live');
        expect(answered.status).toBe('accepted');
        const request = rowsOf<{ user_id: string; status: string; reason: string }>(await db.query(
            'SELECT user_id, status, reason FROM loan_requests WHERE id = $1', [answered.loan_request_id]))[0];
        expect(request).toMatchObject({ user_id: ids[name], status: 'pending' });
        expect(request.reason).toContain('Propuesta de SOMA');
        // Repetir la respuesta no crea otra solicitud.
        expect(await offers.tryAnswer(phones[name], '1', null, new Date('2027-05-15T16:05:00Z'))).toBe(false);
    });
});
