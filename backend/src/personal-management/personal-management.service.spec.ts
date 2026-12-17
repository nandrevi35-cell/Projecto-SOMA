import type { DatabaseService } from '../database.service';
import type { ChargesReportsService } from '../charges/charges-reports.service';
import { nextPersonalObligationDueDate, PersonalManagementService } from './personal-management.service';

function makeClient(outstanding = '24.00', existingRequest = false) {
    const query = jest.fn((sql: string) => {
        if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return Promise.resolve({ rows: [], rowCount: 0 });
        if (sql.includes('FROM personal_loans') && sql.includes('FOR UPDATE')) {
            return Promise.resolve({ rows: [{ id: 'loan-1', borrower_name: 'María', outstanding_amount: outstanding, status: 'active', lent_on: '2026-09-01' }], rowCount: 1 });
        }
        if (sql.includes('FROM personal_loan_payments') && sql.includes('request_id')) return Promise.resolve({ rows: existingRequest ? [{ id: 'payment-1' }] : [], rowCount: existingRequest ? 1 : 0 });
        if (sql.includes('INSERT INTO personal_transactions')) return Promise.resolve({ rows: [{ id: 'tx-1' }], rowCount: 1 });
        if (sql.includes('INSERT INTO personal_loan_payments')) return Promise.resolve({ rows: [], rowCount: 1 });
        if (sql.includes('UPDATE personal_loans')) {
            const remaining = Number(query.mock.calls.at(-1)?.[1]?.[1]);
            return Promise.resolve({ rows: [{ outstanding_amount: remaining.toFixed(2), status: remaining === 0 ? 'paid' : 'active' }], rowCount: 1 });
        }
        throw new Error(`Consulta inesperada: ${sql}`);
    });
    return { query, release: jest.fn() };
}

describe('PersonalManagementService.createPersonalLoanPayment', () => {
    const payment = { amount: 5, paidOn: '2026-09-14', notes: 'Primer abono' };

    it('registra un abono parcial, reduce el saldo y mantiene el cobro activo', async () => {
        const client = makeClient();
        const db = { getClient: jest.fn().mockResolvedValue(client) } as any;
        const service = new PersonalManagementService(db, {} as any);

        await expect(service.createPersonalLoanPayment('user-1', 'loan-1', payment, 'admin-1')).resolves.toEqual({
            success: true,
            outstanding_amount: 19,
            status: 'active',
        });

        expect(client.query).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE'), ['loan-1', 'user-1']);
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO personal_loan_payments'), ['loan-1', 'tx-1', 5, '2026-09-14', 'Primer abono', 'admin-1', null]);
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining('$2::numeric = 0::numeric'), ['loan-1', 19]);
        expect(client.query).toHaveBeenCalledWith('COMMIT');
    });

    it('marca el cobro como pagado cuando el abono cubre el saldo exacto', async () => {
        const client = makeClient('5.00');
        const service = new PersonalManagementService({ getClient: jest.fn().mockResolvedValue(client) } as any, {} as any);

        const result = await service.createPersonalLoanPayment('user-1', 'loan-1', payment, 'admin-1');

        expect(result).toEqual({ success: true, outstanding_amount: 0, status: 'paid' });
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE personal_loans'), ['loan-1', 0]);
    });

    it('rechaza un abono mayor al saldo y revierte sin crear movimientos', async () => {
        const client = makeClient('4.00');
        const service = new PersonalManagementService({ getClient: jest.fn().mockResolvedValue(client) } as any, {} as any);

        await expect(service.createPersonalLoanPayment('user-1', 'loan-1', payment, 'admin-1')).rejects.toThrow('supera el saldo pendiente');

        expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        expect(client.query.mock.calls.some(([sql]: [string]) => sql.includes('INSERT INTO personal_transactions'))).toBe(false);
        expect(client.release).toHaveBeenCalled();
    });

    it('ignora de forma idempotente el reintento del mismo abono', async () => {
        const client = makeClient('19.00', true);
        const service = new PersonalManagementService({ getClient: jest.fn().mockResolvedValue(client) } as any, {} as any);

        await expect(service.createPersonalLoanPayment('user-1', 'loan-1', { ...payment, requestId: '36d7bf1a-1e1e-4ae8-a608-90b75bbaaaa1' }, 'admin-1')).resolves.toEqual({
            success: true, outstanding_amount: 19, status: 'active', duplicate: true,
        });

        expect(client.query.mock.calls.some(([sql]: [string]) => sql.includes('INSERT INTO personal_transactions'))).toBe(false);
        expect(client.query).toHaveBeenCalledWith('COMMIT');
    });
});

describe('nextPersonalObligationDueDate', () => {
    it('mantiene el día 31 al pasar por un mes corto', () => {
        expect(nextPersonalObligationDueDate('2026-01-31', 'monthly', 31)).toBe('2026-02-28');
        expect(nextPersonalObligationDueDate('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
    });

    it('maneja frecuencia semanal y el 29 de febrero anual', () => {
        expect(nextPersonalObligationDueDate('2026-09-28', 'weekly')).toBe('2026-10-05');
        expect(nextPersonalObligationDueDate('2024-02-29', 'yearly', 29)).toBe('2025-02-28');
    });
});


describe('PersonalManagementService.getDashboard', () => {
    it('mantiene el capital actual al consultar movimientos de otro mes', async () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-10-01T02:00:00Z'));
        try {
            const db = { query: jest.fn(async (sql: string) => {
                if (sql.includes('SELECT p.*')) return {rowCount:1,rows:[{opening_balance:'100'}]};
                if (sql.includes('SELECT g.id')) return {rows:[{id:'group',name:'Grupo',slug:'grupo'}]};
                if (sql.includes('AS net')) return {rows:[{net:'10'}]};
                if (sql.includes('AS income')) return {rows:[{income:'10',expense:'0'}]};
                return {rows:[]};
            }) } as any;
            const reports = {getMonthlyMetrics:jest.fn().mockResolvedValue({global:{physicalCash:200}})} as any;
            const result = await new PersonalManagementService(db,reports).getDashboard('user','2026-03');
            expect(reports.getMonthlyMetrics).toHaveBeenCalledWith('group','2026-09');
            expect(result.month).toBe('2026-03');
            expect(result.summary.personal_balance).toBe(110);
            expect(result.summary.balance).toBe(310);
        } finally { jest.useRealTimers(); }
    });

    it('con efectivo: dinero propio = banco + efectivo, y el estado de cuenta y los totales del mes no cuentan los traspasos (docs/efectivo.md)', async () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-12-16T15:00:00Z'));
        try {
            const sqls: string[] = [];
            const answer = (sql: string) => {
                sqls.push(sql);
                if (sql.includes('SELECT p.*')) return {rowCount:1,rows:[{opening_balance:'100', cash_enabled:true, cash_opening_balance:'20'}]};
                if (sql.includes('AS cash_net')) return {rows:[{net:'-30', cash_net:'45.50'}]};
                if (sql.includes('AS income')) return {rows:[{income:'0',expense:'15'}]};
                if (sql.includes('cash_month_start')) return {rows:[{month_start:'100',month_end:'70',cash_month_start:'20',cash_month_end:'65.5'}]};
                return {rows:[]};
            };
            const db = { query: jest.fn((sql: string) => Promise.resolve(answer(sql))) } as unknown as DatabaseService;
            const result = await new PersonalManagementService(db, {} as unknown as ChargesReportsService).getDashboard('user');
            expect(result.summary).toMatchObject({ bank_balance: 70, cash_balance: 65.5, personal_balance: 135.5, cash_enabled: true });
            expect(result.cash_statement).toEqual({ month_start: '20', month_end: '65.5' });
            expect(sqls.find((sql) => sql.includes('AS income'))).toContain("->> 'transfer_id') IS NULL");
            expect(sqls.find((sql) => sql.includes('WITH running'))).toContain('PARTITION BY');
        } finally { jest.useRealTimers(); }
    });
});


describe('PersonalManagementService planning rules', () => {
    it('guarda una recurrencia como regla sin crear transacciones', async () => {
        const db = {
            query: jest.fn()
                .mockResolvedValueOnce({ rowCount: 1, rows: [] })
                .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'recurrence-1' }] }),
        } as any;
        const service = new PersonalManagementService(db, {} as any);

        await expect(service.createRecurrence('user-1', {
            kind: 'expense', frequency: 'monthly', amount: 35,
            description: 'Internet', startOn: '2026-09-20', dayOfMonth: 20,
        }, 'admin-1')).resolves.toEqual({ id: 'recurrence-1' });

        expect(db.query).toHaveBeenCalledTimes(2);
        expect(db.query.mock.calls[1][0]).toContain('INSERT INTO personal_recurrences');
        expect(db.query.mock.calls[1][0]).toContain('INSERT INTO personal_recurrence_history');
        expect(db.query.mock.calls[1][0]).not.toContain('personal_transactions');
    });

    it('permite pendientes de una sola vez sin pedir un día del mes', async () => {
        const db = {
            query: jest.fn()
                .mockResolvedValueOnce({ rowCount: 1, rows: [] })
                .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'obligation-1' }] }),
        } as any;
        const service = new PersonalManagementService(db, {} as any);

        await expect(service.createObligation('user-1', {
            kind: 'expense', frequency: 'one_time', amount: 15,
            description: 'Matrícula', dueOn: '2026-09-25',
        }, 'admin-1')).resolves.toEqual({ id: 'obligation-1' });

        expect(db.query.mock.calls[1][1]).toEqual([
            'user-1', null, 'expense', 'one_time', 15, 'Matrícula',
            '2026-09-25', null, null, 'admin-1',
        ]);
    });
});

describe('PersonalManagementService.deactivateRecurrence', () => {
    it('desactiva solo la regla del usuario y no modifica movimientos', async () => {
        const db = {
            query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [{ id: 'recurrence-1' }] }),
        } as any;
        const service = new PersonalManagementService(db, {} as any);

        await expect(service.deactivateRecurrence('user-1', 'recurrence-1', 'admin-1')).resolves.toEqual({ success: true });

        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE personal_recurrences'), ['recurrence-1', 'user-1', 'admin-1']);
        expect(db.query.mock.calls[0][0]).toContain('INSERT INTO personal_recurrence_history');
        expect(db.query.mock.calls[0][0]).not.toContain('personal_transactions');
    });
});

describe('PersonalManagementService.deactivateObligation', () => {
    it('retira solo el vencimiento activo del usuario y conserva los pagos registrados', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [{ id: 'obligation-1' }] }) } as any;
        const service = new PersonalManagementService(db, {} as any);

        await expect(service.deactivateObligation('user-1', 'obligation-1', '2026-10-01')).resolves.toEqual({ success: true });

        expect(db.query).toHaveBeenCalledWith(expect.stringContaining('SET is_active = false'), ['obligation-1', 'user-1', '2026-10-01']);
        expect(db.query.mock.calls[0][0]).toContain('user_id = $2 AND is_active AND due_on = $3::date');
        expect(db.query.mock.calls[0][0]).not.toMatch(/DELETE|personal_transactions|personal_obligation_payments/);
    });

    it('rechaza un pendiente ya pagado, cambiado o eliminado', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rowCount: 0, rows: [] }) } as any;
        const service = new PersonalManagementService(db, {} as any);

        await expect(service.deactivateObligation('user-1', 'obligation-1', '2026-10-01')).rejects.toThrow('ya cambió o fue eliminado');
    });
});

describe('PersonalManagementService.setCategoryBudget', () => {
    it('guarda una meta mensual de gasto sin crear movimientos', async () => {
        const db = {
            query: jest.fn()
                .mockResolvedValueOnce({ rowCount: 1, rows: [] })
                .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'budget-1', amount: '80' }] }),
        } as any;
        const service = new PersonalManagementService(db, {} as any);

        await expect(service.setCategoryBudget('user-1', {
            categoryId: 'category-1', period: '2026-09', amount: 80,
        }, 'admin-1')).resolves.toMatchObject({ id: 'budget-1' });

        expect(db.query.mock.calls[1][0]).toContain('INSERT INTO personal_category_budgets');
        expect(db.query.mock.calls.flatMap(([sql]: [string]) => sql).join('\n')).not.toContain('INSERT INTO personal_transactions');
    });
});

describe('PersonalManagementService.getBalance (tarjeta de «Mis grupos»)', () => {
    it('devuelve solo el dinero propio (banco + efectivo) sin armar el panel', async () => {
        const query = jest.fn()
            .mockResolvedValueOnce({ rowCount: 1, rows: [{ opening_balance: '100.10', cash_opening_balance: '20' }] })
            .mockResolvedValueOnce({ rows: [{ net: '50.25', cash_net: '-5.05' }] });
        const service = new PersonalManagementService({ query } as unknown as DatabaseService, {} as unknown as ChargesReportsService);
        await expect(service.getBalance('u1')).resolves.toEqual({ personal_balance: 165.3 });
        expect(query).toHaveBeenCalledTimes(2);
    });

    it('responde 404 si no tiene la gestión habilitada', async () => {
        const query = jest.fn().mockResolvedValueOnce({ rowCount: 0, rows: [] });
        await expect(new PersonalManagementService({ query } as unknown as DatabaseService, {} as unknown as ChargesReportsService).getBalance('u1')).rejects.toThrow('no está habilitada');
    });
});
