import { LoansService } from './loans.service';
import type { DatabaseService } from '../database.service';
import type { NotificationQueueService } from '../notifications/notification-queue.service';

const makeQueue = () => ({ enqueue: jest.fn() } as unknown as NotificationQueueService);

describe('LoansService.getLiquidity', () => {
    function makeDb(vals: { collected: number; lent: number; invested: number; movements: number; payouts?: number; withdrawals?: number; sales?: number; missingCapitalTables?: boolean; somaFines?: number }) {
        const query = jest.fn((sql: string) => {
            if (vals.missingCapitalTables && (sql.includes('withdrawals_delivered') || sql.includes('external_sales'))) {
                return Promise.reject(Object.assign(new Error('relation does not exist'), { code: '42P01' }));
            }
            if (sql.includes('withdrawals_delivered')) return Promise.resolve({ rows: [{ withdrawals_delivered: vals.withdrawals || 0 }] });
            if (sql.includes('external_sales')) return Promise.resolve({ rows: [{ external_sales: vals.sales || 0 }] });
            if (sql.includes('total_collected')) return Promise.resolve({ rows: [{ total_collected: vals.collected }] });
            if (sql.includes('total_lent')) return Promise.resolve({ rows: [{ total_lent: vals.lent }] });
            if (sql.includes('total_invested')) return Promise.resolve({ rows: [{ total_invested: vals.invested }] });
            if (sql.includes('movements_net')) return Promise.resolve({ rows: [{ movements_net: vals.movements }] });
            if (sql.includes('annual_closeout_payouts')) return Promise.resolve({ rows: [{ total: vals.payouts || 0 }] });
            // Multas al Fondo SOMA (docs/multas-al-fondo-soma.md): solo si el grupo tiene la opción.
            if (sql.includes('SELECT modules_config FROM savings_groups')) {
                return Promise.resolve({ rows: [{ modules_config: { finesToSomaFund: { enabled: vals.somaFines !== undefined } } }] });
            }
            if (sql.includes('all_time') && sql.includes('voucher_allocations')) {
                return Promise.resolve({ rows: [{ all_time: vals.somaFines || 0, in_range: 0 }] });
            }
            // Pago de gestión (docs/pago-de-gestion.md): sin su migración, nada que descontar.
            if (sql.includes('to_regclass')) return Promise.resolve({ rows: [{ ok: false }] });
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query } as unknown as DatabaseService;
    }

    it('liquidez = recaudado - prestado - invertido + movimientos', async () => {
        const svc = new LoansService(makeDb({ collected: 1000, lent: 600, invested: 100, movements: 50 }), makeQueue());
        const r = await svc.getLiquidity('g1');
        expect(r.totalPaid).toBe(1000);
        expect(r.totalApproved).toBe(600);
        expect(r.availableLiquidity).toBe(350); // 1000 - 600 - 100 + 50
    });

    it('con «Multas al Fondo SOMA» las multas cobradas salen de la caja', async () => {
        const svc = new LoansService(makeDb({ collected: 1000, lent: 600, invested: 100, movements: 50, somaFines: 20.5 }), makeQueue());
        expect((await svc.getLiquidity('g1')).availableLiquidity).toBe(329.5);
    });

    it('nunca es negativa (se acota a 0)', async () => {
        const svc = new LoansService(makeDb({ collected: 100, lent: 600, invested: 0, movements: 0 }), makeQueue());
        const r = await svc.getLiquidity('g1');
        expect(r.availableLiquidity).toBe(0); // max(0, 100 - 600)
    });

    it('resta las entregas de retiro de ahorro extra y suma las ventas externas de actividades', async () => {
        const svc = new LoansService(makeDb({ collected: 1000, lent: 600, invested: 100, movements: 0, withdrawals: 70, sales: 25 }), makeQueue());
        expect((await svc.getLiquidity('g1')).availableLiquidity).toBe(255);
    });

    it('si la migración del ahorro extra aún no se aplicó, la liquidez sigue funcionando', async () => {
        const db = makeDb({ collected: 1000, lent: 600, invested: 0, movements: 0, missingCapitalTables: true });
        expect((await new LoansService(db, makeQueue()).getLiquidity('g1')).availableLiquidity).toBe(400);
    });

    it('descuenta las entregas de cierre del dinero disponible para prestar', async () => {
        const svc = new LoansService(makeDb({ collected: 1000, lent: 600, invested: 100, movements: 50, payouts: 80 }), makeQueue());
        const r = await svc.getLiquidity('g1');
        expect(r.availableLiquidity).toBe(270);
    });
});

describe('LoansService.createLoan', () => {
    function makeClient(config: any = { enabled: true, interestRate: 5, paymentDayOfMonth: 15 }, member: any = { status: 'active' }, takenPeriods: string[] = [], cycleYear = 2026) {
        const chargeInserts: any[][] = [];
        const query = jest.fn((sql: string, params?: any[]) => {
            if (/BEGIN|COMMIT|ROLLBACK/.test(sql)) return Promise.resolve({ rows: [] });
            if (sql.includes('pg_advisory_xact_lock')) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT DISTINCT period FROM charges')) return Promise.resolve({ rows: takenPeriods.map((period) => ({ period })) });
            if (sql.includes('SELECT cycle_year')) return Promise.resolve({ rows: [{ cycle_year: cycleYear }] });
            if (sql.includes('FROM savings_groups')) return Promise.resolve({ rows: [{ modules_config: { loans: config } }] });
            if (sql.includes('FROM group_members')) return Promise.resolve({ rows: member ? [member] : [] });
            if (sql.includes('INSERT INTO loans')) return Promise.resolve({ rows: [{ id: 'loan-1', created_at: new Date('2026-07-15') }] });
            if (sql.includes('INSERT INTO charges')) { chargeInserts.push(params!); return Promise.resolve({ rows: [] }); }
            // Pago de gestión (docs/pago-de-gestion.md): sin su migración, nada que descontar.
            if (sql.includes('to_regclass')) return Promise.resolve({ rows: [{ ok: false }] });
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query, release: jest.fn(), chargeInserts };
    }
    // getPool().connect() para la transacción; query() para el notifyLoanPlan fire-and-forget
    // (con rows vacío no encuentra el préstamo y retorna sin enviar nada).
    const makeDb = (client: any) => ({ getPool: () => ({ connect: async () => client }), query: jest.fn().mockResolvedValue({ rows: [] }) } as any);

    it('genera un par loan_capital/loan_interest por mes con el split correcto', async () => {
        const client = makeClient();
        const svc = new LoansService(makeDb(client), makeQueue());
        // $600, 5% mensual, 4 meses -> capital 150/mes, interés 30/mes
        const res = await svc.createLoan({ groupId: 'g1', userId: 'u1', amount: 600, interestRate: 5, termMonths: 4, simulatedDate: '2026-01-10T15:00:00Z' });
        expect(res).toMatchObject({ success: true, loanId: 'loan-1' });

        const capitals = client.chargeInserts.filter((p) => p[2] === 'loan_capital');
        const interests = client.chargeInserts.filter((p) => p[2] === 'loan_interest');
        expect(capitals).toHaveLength(4);
        expect(interests).toHaveLength(4);
        expect(capitals[0][3]).toBe('150.00'); // params[3] = amount
        expect(interests[0][3]).toBe('30.00');
    });

    it('préstamo de 1 cuota -> un solo par', async () => {
        const client = makeClient({ enabled: true, interestRate: 10 });
        const svc = new LoansService(makeDb(client), makeQueue());
        await svc.createLoan({ groupId: 'g1', userId: 'u1', amount: 300, interestRate: 10, termMonths: 1, simulatedDate: '2026-01-10T15:00:00Z' });
        expect(client.chargeInserts.filter((p) => p[2] === 'loan_capital')).toHaveLength(1);
        expect(client.chargeInserts.filter((p) => p[2] === 'loan_interest')[0][3]).toBe('30.00'); // 300 * 10%
    });

    it('calcula el primer mes con el calendario de Ecuador cerca de medianoche UTC', async () => {
        const client = makeClient();
        const svc = new LoansService(makeDb(client), makeQueue());

        await svc.createLoan({ groupId: 'g1', userId: 'u1', amount: 100, interestRate: 5, termMonths: 1, simulatedDate: '2026-10-01T02:00:00.000Z' });

        const capital = client.chargeInserts.find((params) => params[2] === 'loan_capital');
        expect(capital[5]).toBe('2026-10');
    });
    it('respeta el día configurado y limita febrero al último día', async () => {
        const client = makeClient({ enabled: true, interestRate: 5, paymentDayOfMonth: 31 }, undefined, [], 2027);
        await new LoansService(makeDb(client), makeQueue()).createLoan({ groupId: 'g1', userId: 'u1', amount: 100, interestRate: 5, termMonths: 1, simulatedDate: '2027-01-10T15:00:00Z' });
        expect(client.chargeInserts[0][4].toISOString()).toBe('2027-03-01T04:59:59.999Z');
    });

    it.each([
        [{ enabled: false, interestRate: 5 }, { status: 'active' }],
        [{ enabled: true, interestRate: 5, maxAmount: 50 }, { status: 'active' }],
        [{ enabled: true, interestRate: 10 }, { status: 'active' }],
        [{ enabled: true, interestRate: 5 }, { status: 'suspended' }],
        [{ enabled: true, interestRate: 5 }, null],
    ])('rechaza préstamos incompatibles con el grupo antes de insertar', async (config, member) => {
        const client = makeClient(config, member);
        await expect(new LoansService(makeDb(client), makeQueue()).createLoan({ groupId: 'g1', userId: 'u1', amount: 100, interestRate: 5, termMonths: 1 })).rejects.toThrow();
        expect(client.chargeInserts).toHaveLength(0);
        expect(client.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO loans'))).toBe(false);
        expect(client.release).toHaveBeenCalled();
    });

});

// Cliente transaccional configurable: devuelve filas según el SELECT y registra
// UPDATE/INSERT/DELETE por categoría para poder afirmar sobre ellos.
function makeTxClient(cfg: { loan?: any; countPaid?: number; charges?: any[] }) {
    const calls = { updates: [] as any[][], inserts: [] as any[][], deletes: [] as any[][], insertCharges: [] as any[][], actionLog: [] as any[][] };
    let insertChargeId = 0;
    const query = jest.fn((sql: string, params?: any[]) => {
        if (/^\s*(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return Promise.resolve({ rows: [] });
        if (sql.includes('pg_advisory_xact_lock')) return Promise.resolve({ rows: [] });
        if (sql.includes('SELECT cycle_year')) return Promise.resolve({ rows: [{ cycle_year: 2026 }] });
        if (sql.includes('FROM loans WHERE id')) return Promise.resolve({ rows: cfg.loan ? [cfg.loan] : [] });
        if (sql.includes('COUNT(*) as count')) return Promise.resolve({ rows: [{ count: String(cfg.countPaid ?? 0) }] });
        if (/^\s*SELECT .* FROM charges/.test(sql)) return Promise.resolve({ rows: cfg.charges ?? [] });
        if (/^\s*UPDATE loans/.test(sql)) { calls.updates.push(params!); return Promise.resolve({ rows: [] }); }
        if (/^\s*UPDATE charges/.test(sql)) { calls.updates.push(params!); return Promise.resolve({ rows: [] }); }
        if (/^\s*DELETE FROM charges/.test(sql)) { calls.deletes.push(params!); return Promise.resolve({ rows: [] }); }
        if (sql.includes('INSERT INTO charges')) { calls.insertCharges.push(params!); return Promise.resolve({ rows: [{ id: `new-charge-${++insertChargeId}` }] }); }
        if (sql.includes('INSERT INTO member_action_log')) { calls.actionLog.push(params!); return Promise.resolve({ rows: [] }); }
        // Pago de gestión (docs/pago-de-gestion.md): sin su migración, nada que descontar.
        if (sql.includes('to_regclass')) return Promise.resolve({ rows: [{ ok: false }] });
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query, release: jest.fn(), calls };
}
const dbOf = (client: any) => ({ getPool: () => ({ connect: async () => client }) } as any);
const activeLoan = { id: 'loan-1', group_id: 'g1', user_id: 'u1', status: 'active', amount: 600, original_amount: 600, interest_rate: 5, term_months: 4, created_at: new Date('2026-01-15') };

describe('LoansService.waiveLoanInterest', () => {
    it('condona un cargo loan_interest a $0 y lo marca interest_waived', async () => {
        const client = makeTxClient({ loan: activeLoan, charges: [{ id: 'c1', type: 'loan_interest', amount: '30.00', paid_amount: '0' }] });
        const svc = new LoansService(dbOf(client), makeQueue());
        const r = await svc.waiveLoanInterest('loan-1');
        expect(r).toMatchObject({ success: true, waivedCharges: 1 });
        expect(client.calls.updates[0][0]).toBe('0.00'); // amount -> 0
        expect(client.calls.actionLog).toHaveLength(1); // snapshot para undo
    });

    it('cuota legacy loan_payment se reescribe a solo-capital', async () => {
        const client = makeTxClient({ loan: activeLoan, charges: [{ id: 'c1', type: 'loan_payment', amount: '180.00', paid_amount: '0' }] });
        const svc = new LoansService(dbOf(client), makeQueue());
        await svc.waiveLoanInterest('loan-1'); // capitalPerMonth = 600/4 = 150
        expect(client.calls.updates[0][0]).toBe('150.00');
    });

    it('rechaza préstamos que no están activos/aprobados', async () => {
        const client = makeTxClient({ loan: { ...activeLoan, status: 'paid' } });
        const svc = new LoansService(dbOf(client), makeQueue());
        await expect(svc.waiveLoanInterest('loan-1')).rejects.toThrow();
    });
});

describe('LoansService.consolidateLoanCapital', () => {
    it('suma el capital pendiente en una sola cuota, con el período más antiguo', async () => {
        const client = makeTxClient({
            loan: activeLoan,
            charges: [
                { id: 'c3', type: 'loan_capital', amount: '150.00', paid_amount: '0', period: '2026-05', due_date: 'd5' },
                { id: 'c1', type: 'loan_capital', amount: '150.00', paid_amount: '0', period: '2026-03', due_date: 'd3' },
                { id: 'c2', type: 'loan_capital', amount: '150.00', paid_amount: '0', period: '2026-04', due_date: 'd4' },
            ],
        });
        const svc = new LoansService(dbOf(client), makeQueue());
        const r = await svc.consolidateLoanCapital('loan-1');
        expect(r).toMatchObject({ success: true, consolidatedCharges: 3, remainingCapital: 450 });
        expect(client.calls.insertCharges[0][2]).toBe('450.00'); // amount
        expect(client.calls.insertCharges[0][4]).toBe('2026-03'); // period más antiguo
        expect(client.calls.actionLog).toHaveLength(1);
    });

    it('sin capital pendiente no inserta nada', async () => {
        const client = makeTxClient({ loan: activeLoan, charges: [] });
        const svc = new LoansService(dbOf(client), makeQueue());
        const r = await svc.consolidateLoanCapital('loan-1');
        expect(r).toMatchObject({ consolidatedCharges: 0, chargeId: null });
        expect(client.calls.insertCharges).toHaveLength(0);
    });
});

describe('LoansService.restructureLoan', () => {
    it('re-amortiza el capital restante sobre las cuotas nuevas', async () => {
        // 600 a 4 meses, 2 pagados -> restante 300 principal; a 6 meses -> 4 cuotas de 75
        const client = makeTxClient({ loan: activeLoan, countPaid: 2 });
        const svc = new LoansService(dbOf(client), makeQueue());
        const r = await svc.restructureLoan('loan-1', 6);
        expect(r).toMatchObject({ success: true });
        const capitals = client.calls.insertCharges.filter((p) => p[2] === 'loan_capital');
        const interests = client.calls.insertCharges.filter((p) => p[2] === 'loan_interest');
        expect(capitals).toHaveLength(4);
        expect(capitals[0][3]).toBe('75.00');  // 300 / 4
        expect(interests[0][3]).toBe('30.00'); // interés plano sobre el original: 600 * 5%
    });

    it('rechaza un plazo nuevo <= meses ya pagados', async () => {
        const client = makeTxClient({ loan: activeLoan, countPaid: 3 });
        const svc = new LoansService(dbOf(client), makeQueue());
        await expect(svc.restructureLoan('loan-1', 3)).rejects.toThrow();
    });
});

describe('LoansService — préstamos con cuotas en los mismos meses', () => {
    const txClient = (taken: string[], partial: string[] = []) => {
        const inserts: unknown[][] = [];
        const query = jest.fn((sql: string, params?: unknown[]) => {
            if (/^\s*(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT cycle_year')) return Promise.resolve({ rows: [{ cycle_year: 2026 }] });
            if (sql.includes('FROM savings_groups')) return Promise.resolve({ rows: [{ modules_config: { loans: { enabled: true, interestRate: 5, paymentDayOfMonth: 15 } } }] });
            if (sql.includes('FROM group_members')) return Promise.resolve({ rows: [{ status: 'active' }] });
            if (sql.includes('INSERT INTO loans')) return Promise.resolve({ rows: [{ id: 'loan-2', created_at: new Date('2026-07-15') }] });
            if (sql.includes('pg_advisory_xact_lock')) return Promise.resolve({ rows: [] });
            if (sql.includes('SELECT DISTINCT period FROM charges')) return Promise.resolve({ rows: taken.map((period) => ({ period })) });
            if (sql.includes("status = 'partial'")) return Promise.resolve({ rows: partial.map((period) => ({ period })) });
            if (sql.includes('FROM loans WHERE id')) return Promise.resolve({ rows: [activeLoan] });
            if (sql.includes('COUNT(*) as count')) return Promise.resolve({ rows: [{ count: '1' }] });
            if (/^\s*SELECT .* FROM charges/.test(sql)) return Promise.resolve({ rows: [] });
            if (sql.includes('INSERT INTO charges')) { inserts.push(params ?? []); return Promise.resolve({ rows: [] }); }
            if (/^\s*(UPDATE|DELETE)/.test(sql)) return Promise.resolve({ rows: [] });
            return Promise.reject(new Error(sql));
        });
        return { query, release: jest.fn(), inserts };
    };
    const dbFor = (client: unknown) => ({ getClient: () => Promise.resolve(client), getPool: () => ({ connect: () => Promise.resolve(client) }) }) as never;

    it('rechaza un préstamo nuevo cuyas cuotas caen en meses de otro préstamo, sin crear cuotas', async () => {
        const client = txClient(['2026-08']);
        const svc = new LoansService(dbFor(client), makeQueue());
        await expect(svc.createLoan({ groupId: 'g1', userId: 'u1', amount: 100, interestRate: 5, termMonths: 2, simulatedDate: '2026-07-15T15:00:00Z' }))
            .rejects.toThrow(/ya tiene cuotas de otro préstamo en 2026-08/);
        expect(client.inserts).toHaveLength(0);
        expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('no reestructura si hay una cuota con abono parcial (se duplicaría al regenerar)', async () => {
        const client = txClient([], ['2026-03']);
        const svc = new LoansService(dbFor(client), makeQueue());
        await expect(svc.restructureLoan('loan-1', 6)).rejects.toThrow(/abono parcial \(2026-03\)/);
        expect(client.inserts).toHaveLength(0);
    });

    it('no reestructura hacia meses donde el socio ya tiene cuotas de otro préstamo', async () => {
        const client = txClient(['2026-06']);
        const svc = new LoansService(dbFor(client), makeQueue());
        await expect(svc.restructureLoan('loan-1', 6)).rejects.toThrow(/2026-06/);
        expect(client.inserts).toHaveLength(0);
    });
});
