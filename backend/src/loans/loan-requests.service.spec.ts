import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { DatabaseService } from '../database.service';
import type { NotificationQueueService } from '../notifications/notification-queue.service';
import type { TimeService } from '../time/time.service';
import type { CreateLoanInput, LoansService } from './loans.service';
import { LoanRequestsService, maxRequestTerm } from './loan-requests.service';
import {
    buildLoanRequestAdjustedMessage,
    buildLoanRequestAdminAlertMessage,
    buildLoanRequestRejectedMessage,
} from './loan-request-message-builder';

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('maxRequestTerm', () => {
    const next12 = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'];

    it('llega hasta diciembre del ciclo', () => {
        expect(maxRequestTerm(next12, 2026, [])).toBe(6);
    });

    it('se corta en el primer mes con cuotas de otro préstamo', () => {
        expect(maxRequestTerm(next12, 2026, ['2026-10', '2026-11'])).toBe(3);
        expect(maxRequestTerm(next12, 2026, ['2026-07'])).toBe(0);
    });

    it('en diciembre ya no queda plazo (la primera cuota sería en enero del año siguiente)', () => {
        expect(maxRequestTerm(['2027-01', '2027-02'], 2026, [])).toBe(0);
    });
});

type Row = Record<string, unknown>;
type Result = { rows: Row[] };
type Responder = (sql: string, params: unknown[]) => Result | undefined;

// Base falsa: cada consulta se resuelve con el primer "responder" que la reconoce. Registra
// todas las consultas para poder afirmar qué se escribió y en qué orden.
function makeDb(responders: Responder[]) {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const query = jest.fn((sql: string, params: unknown[] = []): Promise<Result> => {
        calls.push({ sql, params });
        if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql.trim())) return Promise.resolve({ rows: [] });
        try {
            for (const responder of responders) {
                const result = responder(sql, params);
                if (result) return Promise.resolve(result);
            }
        } catch (error) {
            return Promise.reject(error as Error);
        }
        return Promise.reject(new Error(`Consulta inesperada: ${sql}`));
    });
    const client = { query, release: jest.fn() };
    const db = { query, getPool: () => ({ connect: () => Promise.resolve(client) }) } as unknown as DatabaseService;
    return { db, calls };
}

const loansConfig = { enabled: true, interestRate: 5, paymentDayOfMonth: 15, maxAmount: 500 };
const group = (config: Row = loansConfig) => (sql: string) =>
    sql.includes('FROM savings_groups WHERE id::text') ? { rows: [{ id: 'g1', name: 'Grupo Uno', cycle_year: 2026, modules_config: { loans: config } }] } : undefined;
const member = (status: string | null = 'active') => (sql: string) =>
    sql.includes('FROM group_members') ? { rows: status ? [{ status }] : [] } : undefined;
const pendingExists = (exists: boolean) => (sql: string) =>
    sql.includes("FROM loan_requests WHERE group_id = $1 AND user_id = $2 AND status = 'pending'") ? { rows: exists ? [{}] : [] } : undefined;
const takenPeriods = (periods: string[] = []) => (sql: string) =>
    sql.includes('SELECT DISTINCT period FROM charges') ? { rows: periods.map((period) => ({ period })) } : undefined;
const misc: Responder = (sql) => {
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
    if (sql.includes('INSERT INTO loan_requests')) return { rows: [{ id: 'req-1' }] };
    if (sql.includes('CONCAT_WS')) return { rows: [{ name: 'Ana Pérez' }] };
    if (sql.includes('INSERT INTO notification_logs')) return { rows: [{ id: 'log-1' }] };
    if (sql.includes('FROM users u, savings_groups g')) return { rows: [{ first_name: 'Ana', telefono: '0991234567', group_name: 'Grupo Uno' }] };
    return undefined;
};

// 10 de junio de 2026 (reloj del negocio): la primera cuota sería julio; el ciclo da 6 meses.
const time = { now: () => new Date('2026-06-10T15:00:00Z') } as unknown as TimeService;

function makeQueue() {
    const enqueue = jest.fn<Promise<boolean>, [string, string]>(() => Promise.resolve(true));
    return { queue: { enqueue } as unknown as NotificationQueueService, enqueue };
}

function makeLoans() {
    const createLoanWithClient = jest.fn<Promise<string>, [unknown, CreateLoanInput]>(() => Promise.resolve('loan-9'));
    const notifyLoanPlan = jest.fn<Promise<void>, [string]>(() => Promise.resolve());
    return { loans: { createLoanWithClient, notifyLoanPlan } as unknown as LoansService, createLoanWithClient, notifyLoanPlan };
}

const service = (db: DatabaseService, loans = makeLoans(), queue = makeQueue()) =>
    new LoanRequestsService(db, loans.loans, time, queue.queue);

describe('LoanRequestsService.create (socio)', () => {
    const OLD_ENV = process.env.ADMIN_WHATSAPP_PHONE;
    beforeEach(() => { process.env.ADMIN_WHATSAPP_PHONE = '0990000000'; });
    afterAll(() => { process.env.ADMIN_WHATSAPP_PHONE = OLD_ENV; });

    const build = (responders: Responder[]) => {
        const { db, calls } = makeDb(responders);
        const queue = makeQueue();
        return { svc: service(db, makeLoans(), queue), calls, queue };
    };

    it('registra la solicitud con la tasa vigente y avisa a la administración', async () => {
        const { svc, calls, queue } = build([group(), member(), pendingExists(false), takenPeriods(), misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 300, termMonths: 3, reason: '  Arreglo del techo ' }))
            .resolves.toEqual({ id: 'req-1', status: 'pending' });
        const insert = calls.find((c) => c.sql.includes('INSERT INTO loan_requests'))!;
        expect(insert.params).toEqual(['g1', 'u1', '300.00', 3, 5, 'Arreglo del techo']);
        expect(calls.some((c) => c.sql.trim() === 'COMMIT')).toBe(true);
        await flush();
        expect(queue.enqueue).toHaveBeenCalledTimes(1);
        expect(queue.enqueue.mock.calls[0][0]).toBe('0990000000');
        expect(queue.enqueue.mock.calls[0][1]).toContain('Pide $300.00 a 3 meses');
        const log = calls.find((c) => c.sql.includes('INSERT INTO notification_logs'))!;
        expect(log.params[7]).toBe('loan-request:req-1:new');
    });

    it('rechaza a quien no pertenece al grupo', async () => {
        const { svc } = build([group(), member(null), misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 100, termMonths: 1 })).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('un socio suspendido no puede pedir', async () => {
        const { svc, calls } = build([group(), member('suspended'), pendingExists(false), takenPeriods(), misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 100, termMonths: 1 })).rejects.toThrow(/suspendida/);
        expect(calls.some((c) => c.sql.includes('INSERT INTO loan_requests'))).toBe(false);
    });

    it('con préstamos deshabilitados no se puede pedir', async () => {
        const { svc } = build([group({ ...loansConfig, enabled: false }), member(), pendingExists(false), takenPeriods(), misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 100, termMonths: 1 })).rejects.toThrow(/no están habilitados/);
    });

    it('solo una solicitud pendiente a la vez', async () => {
        const { svc } = build([group(), member(), pendingExists(true), takenPeriods(), misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 100, termMonths: 1 })).rejects.toThrow(/solicitud pendiente/);
    });

    it('si dos envíos se cruzan, el índice único lo convierte en conflicto', async () => {
        const unique: Responder = (sql) => {
            if (sql.includes('INSERT INTO loan_requests')) throw Object.assign(new Error('duplicate'), { code: '23505' });
            return undefined;
        };
        const { svc } = build([group(), member(), pendingExists(false), takenPeriods(), unique, misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 100, termMonths: 1 })).rejects.toBeInstanceOf(ConflictException);
    });

    it('respeta el monto máximo del grupo', async () => {
        const { svc } = build([group(), member(), pendingExists(false), takenPeriods(), misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 600, termMonths: 1 })).rejects.toThrow(/máximo por préstamo en este grupo es \$500\.00/);
    });

    it('el plazo no puede pasar de diciembre', async () => {
        const { svc } = build([group(), member(), pendingExists(false), takenPeriods(), misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 100, termMonths: 7 })).rejects.toThrow(/hasta 6 meses/);
    });

    it('no puede cruzarse con las cuotas de otro préstamo', async () => {
        const { svc } = build([group(), member(), pendingExists(false), takenPeriods(['2026-07']), misc]);
        await expect(svc.create('u1', { groupId: 'g1', amount: 100, termMonths: 1 })).rejects.toThrow(/cuota de préstamo en julio de 2026/);
    });
});

describe('LoanRequestsService.getMine', () => {
    it('devuelve las solicitudes propias y las reglas de hoy', async () => {
        const own: Responder = (sql) => sql.includes('LIMIT 50') ? { rows: [{ id: 'req-1', status: 'rejected' }] } : undefined;
        const { db } = makeDb([group(), member(), own, pendingExists(false), takenPeriods(['2026-10']), misc]);
        const svc = service(db);
        const res = await svc.getMine('u1', 'grupo-uno');
        expect(res.requests).toHaveLength(1);
        expect(res.eligibility).toMatchObject({ canRequest: true, maxTerm: 3, maxAmount: 500, interestRate: 5, firstPeriod: '2026-07' });
    });
});

describe('LoanRequestsService.cancel', () => {
    it('cancela solo una solicitud propia y pendiente', async () => {
        const update: Responder = (sql, params) => sql.includes("SET status = 'cancelled'") ? { rows: params[1] === 'u1' ? [{ id: 'req-1' }] : [] } : undefined;
        const { db, calls } = makeDb([update]);
        const svc = service(db);
        await expect(svc.cancel('u1', 'req-1')).resolves.toEqual({ id: 'req-1', status: 'cancelled' });
        expect(calls[0].sql).toContain("AND user_id = $2 AND status = 'pending'");
    });

    it('la de otro socio no existe para él; una ya resuelta es conflicto', async () => {
        const update: Responder = (sql) => sql.includes("SET status = 'cancelled'") ? { rows: [] } : undefined;
        const lookup = (rows: Row[]): Responder => (sql) => sql.includes('SELECT status FROM loan_requests') ? { rows } : undefined;
        let { db } = makeDb([update, lookup([])]);
        await expect(service(db).cancel('u2', 'req-1')).rejects.toBeInstanceOf(NotFoundException);
        ({ db } = makeDb([update, lookup([{ status: 'approved' }])]));
        await expect(service(db).cancel('u1', 'req-1')).rejects.toThrow('ya fue aprobada');
    });
});

describe('LoanRequestsService.approve (administración)', () => {
    const request = (status = 'pending') => (sql: string) =>
        sql.includes('FOR UPDATE')
            ? { rows: [{ id: 'req-1', group_id: 'g1', user_id: 'u1', amount: '300.00', term_months: 3, interest_rate: '5.00', reason: 'Techo', status }] }
            : undefined;
    const update: Responder = (sql) => sql.includes("SET status = 'approved'") ? { rows: [] } : undefined;

    it('crea el préstamo con lo pedido en la misma transacción y luego manda el plan', async () => {
        const { db, calls } = makeDb([request(), group(), update, misc]);
        const loans = makeLoans();
        const queue = makeQueue();
        const svc = service(db, loans, queue);
        await expect(svc.approve('req-1', 'admin', {})).resolves.toEqual({ id: 'req-1', status: 'approved', loanId: 'loan-9', adjusted: false });

        expect(loans.createLoanWithClient).toHaveBeenCalledWith(expect.anything(), {
            groupId: 'g1', userId: 'u1', amount: 300, interestRate: 5, termMonths: 3,
            notes: 'Solicitud del socio: Techo', simulatedDate: '2026-06-10T15:00:00.000Z',
        });
        const order = calls.map((c) => c.sql.trim().split(/\s+/).slice(0, 2).join(' '));
        expect(order.indexOf('BEGIN')).toBeLessThan(order.findIndex((s) => s.startsWith('UPDATE loan_requests')));
        expect(order.findIndex((s) => s.startsWith('UPDATE loan_requests'))).toBeLessThan(order.indexOf('COMMIT'));
        const saved = calls.find((c) => c.sql.includes("SET status = 'approved'"))!;
        expect(saved.params).toEqual(['req-1', '300.00', 3, null, 'admin', 'loan-9']);
        await flush();
        expect(loans.notifyLoanPlan).toHaveBeenCalledWith('loan-9');
        expect(queue.enqueue).not.toHaveBeenCalled(); // sin cambios, solo el plan de pago
    });

    it('con cambios: guarda lo aprobado y avisa el cambio ANTES del plan de pago', async () => {
        const { db, calls } = makeDb([request(), group(), update, misc]);
        const loans = makeLoans();
        const queue = makeQueue();
        const order: string[] = [];
        queue.enqueue.mockImplementation(() => { order.push('cambios'); return Promise.resolve(true); });
        loans.notifyLoanPlan.mockImplementation(() => { order.push('plan'); return Promise.resolve(); });
        const svc = service(db, loans, queue);
        const res = await svc.approve('req-1', 'admin', { amount: 200, termMonths: 2, note: 'Es lo disponible' });
        expect(res.adjusted).toBe(true);
        expect(loans.createLoanWithClient.mock.calls[0][1]).toMatchObject({ amount: 200, termMonths: 2 });
        expect(calls.find((c) => c.sql.includes("SET status = 'approved'"))!.params).toEqual(['req-1', '200.00', 2, 'Es lo disponible', 'admin', 'loan-9']);
        await flush(); await flush();
        expect(queue.enqueue).toHaveBeenCalledTimes(1);
        expect(queue.enqueue.mock.calls[0][1]).toContain('pediste $300.00, se aprobó $200.00');
        expect(loans.notifyLoanPlan).toHaveBeenCalledWith('loan-9');
        expect(order).toEqual(['cambios', 'plan']);
    });

    it('es idempotente: una solicitud ya aprobada no crea otro préstamo', async () => {
        const { db, calls } = makeDb([request('approved'), group(), update, misc]);
        const loans = makeLoans();
        const svc = service(db, loans);
        await expect(svc.approve('req-1', 'admin', {})).rejects.toThrow('ya fue aprobada');
        expect(loans.createLoanWithClient).not.toHaveBeenCalled();
        expect(calls.some((c) => c.sql.trim() === 'ROLLBACK')).toBe(true);
    });

    it('si el préstamo no pasa las reglas (p. ej. se cruza con otro), la solicitud sigue pendiente', async () => {
        const { db, calls } = makeDb([request(), group(), update, misc]);
        const loans = makeLoans();
        loans.createLoanWithClient.mockRejectedValue(new BadRequestException('El socio ya tiene cuotas de otro préstamo en 2026-07.'));
        const svc = service(db, loans);
        await expect(svc.approve('req-1', 'admin', {})).rejects.toThrow(/cuotas de otro préstamo/);
        expect(calls.some((c) => c.sql.includes("SET status = 'approved'"))).toBe(false);
        expect(calls.some((c) => c.sql.trim() === 'ROLLBACK')).toBe(true);
        expect(loans.notifyLoanPlan).not.toHaveBeenCalled();
    });
});

describe('LoanRequestsService.reject (administración)', () => {
    it('rechaza una pendiente con motivo y avisa al socio', async () => {
        const update: Responder = (sql) => sql.includes("SET status = 'rejected'")
            ? { rows: [{ id: 'req-1', group_id: 'g1', user_id: 'u1', amount: 300, term_months: 3 }] } : undefined;
        const { db, calls } = makeDb([update, misc]);
        const queue = makeQueue();
        const svc = service(db, makeLoans(), queue);
        await expect(svc.reject('req-1', 'admin', '  Sin fondos este mes ')).resolves.toEqual({ id: 'req-1', status: 'rejected' });
        expect(calls[0].params).toEqual(['req-1', 'Sin fondos este mes', 'admin']);
        await flush(); await flush();
        expect(queue.enqueue.mock.calls[0][0]).toBe('0991234567');
        expect(queue.enqueue.mock.calls[0][1]).toContain('Motivo: Sin fondos este mes.');
    });

    it('no se puede rechazar una ya aprobada', async () => {
        const update: Responder = (sql) => sql.includes("SET status = 'rejected'") ? { rows: [] } : undefined;
        const lookup: Responder = (sql) => sql.includes('SELECT status FROM loan_requests') ? { rows: [{ status: 'approved' }] } : undefined;
        const { db } = makeDb([update, lookup]);
        await expect(service(db).reject('req-1', 'admin', 'Motivo'))
            .rejects.toThrow('ya fue aprobada');
    });
});

describe('textos de WhatsApp de solicitudes', () => {
    it('nunca dejan pasar formato de WhatsApp desde nombres o motivos', () => {
        const text = buildLoanRequestAdminAlertMessage({ memberName: '*Ana*', groupName: 'G_1', amount: 1234.5, termMonths: 1, reason: '~urgente~' });
        expect(text).toContain('Socio: Ana');
        expect(text).toContain('Pide $1,234.50 a 1 mes.');
        expect(text).toContain('Motivo: urgente');
    });

    it('el rechazo aclara que no se registró nada', () => {
        const text = buildLoanRequestRejectedMessage({ firstName: 'Ana', groupName: 'Grupo', amount: 300, termMonths: 3, reason: 'Sin fondos' });
        expect(text).toContain('No se registró ningún préstamo ni cuota a tu nombre.');
    });

    it('la aprobación con cambios solo lista lo que cambió', () => {
        const text = buildLoanRequestAdjustedMessage({
            firstName: 'Ana', groupName: 'Grupo', requestedAmount: 300, requestedTermMonths: 3, requestedRate: 5,
            approvedAmount: 300, approvedTermMonths: 2, approvedRate: 5,
        });
        expect(text).toContain('Plazo: pediste 3 meses, se aprobó a 2 meses.');
        expect(text).not.toContain('Monto:');
        expect(text).not.toContain('Interés:');
    });
});
