import { ChargesReportsService } from './charges-reports.service';

// getVouchersByGroup se movió de ChargesService a ChargesReportsService (refactor de
// reportes). Mismo comportamiento: tope de 300 en el historial global, sin tope al
// filtrar por period.
describe('ChargesReportsService.getVouchersByGroup', () => {
    it('limita a los 300 más recientes en modo global (sin period)', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
        const service = new ChargesReportsService(db);
        await service.getVouchersByGroup('group-1');
        const [sql] = db.query.mock.calls[0];
        expect(sql).toContain('LIMIT 300');
    });

    it('no limita cuando se pasa un period explícito', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
        const service = new ChargesReportsService(db);
        await service.getVouchersByGroup('group-1', '2026-07');
        const [sql] = db.query.mock.calls[0];
        expect(sql).not.toContain('LIMIT');
    });
});

describe('ChargesReportsService.getMemberReport', () => {
    it('includes the original voucher evidence for historical fine details without modifying balances', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
        const result = await new ChargesReportsService(db).getMemberReport('group-1', 'member-1');
        expect(result).toEqual({ charges: [], payments: [], transfers: [], loans: [] });
        const paymentSql = db.query.mock.calls[1][0];
        expect(paymentSql).toContain('v.amount AS voucher_amount');
        expect(paymentSql).toContain('v.url AS voucher_url');
        expect(paymentSql).toContain('i.voucher_id = v.id');
        expect(paymentSql).toContain('v.transaction_id');
        expect(paymentSql).toContain('v.bank_name');
        expect(paymentSql).toContain('c.group_id = $1 AND c.user_id = $2');
        const chargeSql = db.query.mock.calls[0][0];
        expect(chargeSql).toContain('source.id = c.source_charge_id');
    });
});

describe('ChargesReportsService.getMonthlyMetrics', () => {
    it('keeps this month, earlier debt and cash receipts separate for every category', async () => {
        const rows = [
            [
                { type: 'adminFee', current_expected: '9', overdue: '0.5' },
                { type: 'fee', current_expected: '460', overdue: '0' },
                { type: 'loan_capital', current_expected: '1409.16', overdue: '483.07' },
                { type: 'loan_interest', current_expected: '187.50', overdue: '0' },
            ],
            [{ type: 'adminFee', total_collected: '10', total_fines: '0' }],
            [{ total_collected_all_time: '1863.16' }],
            [{ count: '0', total: '0' }],
            [{ voucher_count: '20', voucher_total: '1863.16', assigned_total: '1863.16', mismatched_count: '0' }],
        ];
        let call = 0;
        const db = { query: jest.fn().mockImplementation(() => Promise.resolve({ rows: rows[call++] ?? [{ total: '0', movements_net: '0' }] })) } as any;
        const service = new ChargesReportsService(db);

        const result = await service.getMonthlyMetrics('group-1', '2026-09');

        expect(result.projected.find(row => row.type === 'adminFee')?.total_projected).toBe('9');
        expect(result.projected.find(row => row.type === 'fee')?.total_projected).toBe('460');
        expect(result.projected.find(row => row.type === 'loan_interest')?.total_projected).toBe('187.50');
        expect(result.overdue.find(row => row.type === 'loan_capital')?.total_overdue).toBe('483.07');
        expect(result.collected.find(row => row.type === 'adminFee')?.total_collected).toBe('10');
        expect(result.cashReconciliation).toEqual({ voucherCount: 20, voucherTotal: 1863.16, assignedTotal: 1863.16, mismatchedCount: 0 });
        const [expectedSql, expectedParams] = db.query.mock.calls[0];
        expect(expectedSql).toContain('WHERE period = $2');
        expect(expectedSql).toContain('WHERE period < $2');
        expect(expectedSql).toContain('v.date < $3');
        expect(expectedSql).toContain('it.to_charge_id');
        expect(expectedSql).toContain('it.amount - COALESCE(it.fine_amount, 0)');
        expect(expectedSql).not.toContain('it.from_charge_id');
        expect(expectedParams[0]).toBe('group-1');
        expect(expectedParams[1]).toBe('2026-09');
        expect(db.query.mock.calls[1][0]).not.toContain('internal_transfers');
        expect(db.query.mock.calls[2][0]).not.toContain('internal_transfers');
        expect(db.query.mock.calls[2][0]).toContain('FROM vouchers');
        expect(db.query.mock.calls[4][0]).toContain('mismatched_count');
        expect(db.query.mock.calls[8][0]).not.toContain('internal_transfers');
    });

    it('does not carry previous charges into a month with no new bill', async () => {
        const rows = [
            [{ type: 'adminFee', current_expected: '0', overdue: '9' }],
        ];
        let call = 0;
        const db = { query: jest.fn().mockImplementation(() => Promise.resolve({ rows: rows[call++] ?? [{ total: '0', movements_net: '0' }] })) } as any;
        const service = new ChargesReportsService(db);

        const result = await service.getMonthlyMetrics('group-1', '2026-10');

        expect(result.projected.find(row => row.type === 'adminFee')?.total_projected).toBe('0');
        expect(result.overdue.find(row => row.type === 'adminFee')?.total_overdue).toBe('9');
    });

    it('counts transfers as a separate non-cash fact, not as collections', async () => {
        const responses = new Map<number, object[]>([
            [0, [{ type: 'fee', current_expected: '460', overdue: '0' }]],
            [1, [{ type: 'fee', total_collected: '480', total_fines: '0' }]],
            [2, [{ total_collected_all_time: '1705.49' }]],
            [3, [{ count: '57', total: '380' }]],
            [4, [{ voucher_count: '21', voucher_total: '1705.49', assigned_total: '1705.49', mismatched_count: '0' }]],
            [16, [{ type: 'loan_interest', total_settled: '115', total_fines: '67.07' }]],
            [17, [{ type: 'loan_interest', total_settled: '115', total_fines: '67.07' }]],
            [18, [{ all_time: '25', monthly: '25' }]],
        ]);
        let call = 0;
        const db = { query: jest.fn().mockImplementation(() => Promise.resolve({ rows: responses.get(call++) ?? [{ total: '0', movements_net: '0' }] })) } as any;
        const result = await new ChargesReportsService(db).getMonthlyMetrics('group-1', '2026-07');

        expect(result.collected.find(row => row.type === 'fee')?.total_collected).toBe('480');
        expect(result.internalTransfers).toEqual({ count: 57, total: 380 });
        expect(result.settled).toEqual([{ type: 'loan_interest', total_settled: '115', total_fines: '67.07' }]);
        expect(result.yearlySettled).toEqual(result.settled);
        expect(result.global.totalCollectedAllTime).toBe(1705.49);
        expect(result.global.physicalCash).toBe(1680.49);
        expect(result.global.closeoutPayoutsMonthly).toBe(25);
        expect(db.query.mock.calls[18][0]).toContain('reversed_at >= $3');
        const [settledSql, settledParams] = db.query.mock.calls[16];
        expect(settledSql).toContain('it.to_charge_id');
        expect(settledSql).toContain('it.date >= $2 AND it.date <= $3');
        expect(settledSql).toContain('amount - COALESCE(fine_amount, 0)');
        expect(settledSql).not.toContain('from_charge_id');
        expect(settledParams[0]).toBe('group-1');
    });
});

describe('ChargesReportsService cash-only collections', () => {
    it('excludes internal reallocations from monthly and global collection categories', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
        const service = new ChargesReportsService(db);

        await service.getMonthlyCollections('group-1', '2026-07');
        await service.getGlobalCollections('group-1');

        expect(db.query.mock.calls[0][0]).toContain('v.date >= $2');
        expect(db.query.mock.calls[0][0]).not.toContain('internal_transfers');
        expect(db.query.mock.calls[1][0]).not.toContain('internal_transfers');
    });
});

describe('ChargesReportsService interest simulation adjustments', () => {
    it('rejects a distribution request outside the group cycle', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [{ cycle_year: 2026 }] }) } as any;
        const service = new ChargesReportsService(db);
        await expect(service.getInterestDistribution('group-1', 2027)).rejects.toThrow('ciclo del grupo');
        expect(db.query).toHaveBeenCalledTimes(1);
    });

    it('stores a simulation adjustment without touching vouchers or liquidity', async () => {
        const db = { query: jest.fn()
            .mockResolvedValueOnce({ rows: [{ cycle_year: 2026 }] })
            .mockResolvedValueOnce({ rows: [{ id: 'adjustment-1' }] }) } as any;
        const service = new ChargesReportsService(db);

        await expect(service.createInterestSimulationAdjustment('group-1', {
            target: 'planned', amount: -25.5, description: 'Escenario conservador', effectiveDate: '2026-09-01',
        }, 'admin')).resolves.toEqual({ id: 'adjustment-1' });

        const [sql, params] = db.query.mock.calls[1];
        expect(sql).toContain('INSERT INTO interest_simulation_adjustments');
        expect(sql).not.toContain('liquidity_movements');
        expect(params).toEqual(['group-1', 'planned', -25.5, 'Escenario conservador', '2026-09-01', 'admin']);
    });

    it('rejects a zero-value adjustment', async () => {
        const db = { query: jest.fn() } as any;
        const service = new ChargesReportsService(db);
        await expect(service.createInterestSimulationAdjustment('group-1', {
            target: 'collected', amount: 0, description: 'No-op', effectiveDate: '2026-09-01',
        }, 'admin')).rejects.toThrow('distinto de cero');
        expect(db.query).not.toHaveBeenCalled();
    });

    it('keeps pending interest unchanged when collected and planned receive equal adjustments', async () => {
        const db = {
            query: jest.fn()
                .mockResolvedValueOnce({ rows: [{ cycle_year: 2026 }] })
                .mockResolvedValueOnce({ rows: [{ id: 'member-1', full_name: 'Socio Uno', status: 'suspended' }] })
                .mockResolvedValueOnce({ rows: [{ user_id: 'member-1', interest_generated: '1204.04' }] })
                .mockResolvedValueOnce({ rows: [{ user_id: 'member-1', pending_interest: '440' }] })
                .mockResolvedValueOnce({ rows: [{ user_id: 'member-1', ahorro: '100' }] })
                .mockResolvedValueOnce({ rows: [
                    { target: 'collected', total: '-323.64' },
                    { target: 'planned', total: '-323.64' },
                ] })
                .mockResolvedValueOnce({ rows: [{ user_id: 'member-1', fee_contributions: '100', agasajo_contributions: '20' }] }),
        } as any;
        const service = new ChargesReportsService(db);

        const result = await service.getInterestDistribution('group-1', 2026);

        expect(result.totalInterestCollected).toBe(880.4);
        expect(result.totalInterestPending).toBe(440);
        expect(result.future.totalInterest).toBe(1320.4);
        expect(result.current.distribution[0].attributedInterest).toBe(880.4);
        expect(result.future.distribution[0].attributedInterest).toBe(1320.4);
        expect(result.current.distribution[0].personalThreshold).toBe(572.26);
        expect(result.current.distribution[0].status).toBe('suspended');
        expect(result.current.distribution[0].feeContributions).toBe(100);
        expect(result.current.distribution[0].agasajoContributions).toBe(20);
        const [membersSql] = db.query.mock.calls[1];
        expect(membersSql.indexOf('u.second_name')).toBeLessThan(membersSql.indexOf('u.first_name'));
        expect(membersSql).toContain("CONCAT_WS(' - '");
        const [contributionSql] = db.query.mock.calls[6];
        expect(contributionSql).toContain("c.type IN ('fee', 'agasajo')");
        expect(contributionSql).toContain('va.amount - COALESCE(va.fine_amount, 0)');
        expect(contributionSql).not.toContain('internal_transfers');
    });
});
