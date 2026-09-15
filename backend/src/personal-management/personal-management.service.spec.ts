import { PersonalManagementService } from './personal-management.service';

function makeClient(outstanding = '24.00') {
    const query = jest.fn((sql: string) => {
        if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return Promise.resolve({ rows: [], rowCount: 0 });
        if (sql.includes('FROM personal_loans') && sql.includes('FOR UPDATE')) {
            return Promise.resolve({ rows: [{ id: 'loan-1', borrower_name: 'María', outstanding_amount: outstanding }], rowCount: 1 });
        }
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
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO personal_loan_payments'), ['loan-1', 'tx-1', 5, '2026-09-14', 'Primer abono', 'admin-1']);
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
});
