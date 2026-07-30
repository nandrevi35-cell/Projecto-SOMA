import { LoansService } from './loans.service';

const makeQueue = () => ({ enqueue: jest.fn() } as any);

describe('LoansService.getLiquidity', () => {
    function makeDb(vals: { collected: number; lent: number; invested: number; movements: number }) {
        const query = jest.fn((sql: string) => {
            if (sql.includes('total_collected')) return Promise.resolve({ rows: [{ total_collected: vals.collected }] });
            if (sql.includes('total_lent')) return Promise.resolve({ rows: [{ total_lent: vals.lent }] });
            if (sql.includes('total_invested')) return Promise.resolve({ rows: [{ total_invested: vals.invested }] });
            if (sql.includes('movements_net')) return Promise.resolve({ rows: [{ movements_net: vals.movements }] });
            throw new Error(`Unexpected query: ${sql}`);
        });
        return { query } as any;
    }

    it('liquidez = recaudado - prestado - invertido + movimientos', async () => {
        const svc = new LoansService(makeDb({ collected: 1000, lent: 600, invested: 100, movements: 50 }), makeQueue());
        const r = await svc.getLiquidity('g1');
        expect(r.totalPaid).toBe(1000);
        expect(r.totalApproved).toBe(600);
        expect(r.availableLiquidity).toBe(350); // 1000 - 600 - 100 + 50
    });

    it('nunca es negativa (se acota a 0)', async () => {
        const svc = new LoansService(makeDb({ collected: 100, lent: 600, invested: 0, movements: 0 }), makeQueue());
        const r = await svc.getLiquidity('g1');
        expect(r.availableLiquidity).toBe(0); // max(0, 100 - 600)
    });
});

describe('LoansService.createLoan', () => {
    function makeClient() {
        const chargeInserts: any[][] = [];
        const query = jest.fn((sql: string, params?: any[]) => {
            if (/BEGIN|COMMIT|ROLLBACK/.test(sql)) return Promise.resolve({ rows: [] });
            if (sql.includes('INSERT INTO loans')) return Promise.resolve({ rows: [{ id: 'loan-1', created_at: new Date('2026-07-15') }] });
            if (sql.includes('INSERT INTO charges')) { chargeInserts.push(params!); return Promise.resolve({ rows: [] }); }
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
        const res = await svc.createLoan({ groupId: 'g1', userId: 'u1', amount: 600, interestRate: 5, termMonths: 4 });
        expect(res).toMatchObject({ success: true, loanId: 'loan-1' });

        const capitals = client.chargeInserts.filter((p) => p[2] === 'loan_capital');
        const interests = client.chargeInserts.filter((p) => p[2] === 'loan_interest');
        expect(capitals).toHaveLength(4);
        expect(interests).toHaveLength(4);
        expect(capitals[0][3]).toBe('150.00'); // params[3] = amount
        expect(interests[0][3]).toBe('30.00');
    });

    it('préstamo de 1 cuota -> un solo par', async () => {
        const client = makeClient();
        const svc = new LoansService(makeDb(client), makeQueue());
        await svc.createLoan({ groupId: 'g1', userId: 'u1', amount: 300, interestRate: 10, termMonths: 1 });
        expect(client.chargeInserts.filter((p) => p[2] === 'loan_capital')).toHaveLength(1);
        expect(client.chargeInserts.filter((p) => p[2] === 'loan_interest')[0][3]).toBe('30.00'); // 300 * 10%
    });
});
