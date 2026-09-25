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

describe('ChargesReportsService interest simulation adjustments', () => {
    it('stores a simulation adjustment without touching vouchers or liquidity', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [{ id: 'adjustment-1' }] }) } as any;
        const service = new ChargesReportsService(db);

        await expect(service.createInterestSimulationAdjustment('group-1', {
            target: 'planned', amount: -25.5, description: 'Escenario conservador', effectiveDate: '2026-09-01',
        }, 'admin')).resolves.toEqual({ id: 'adjustment-1' });

        const [sql, params] = db.query.mock.calls[0];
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
        const [contributionSql] = db.query.mock.calls[5];
        expect(contributionSql).toContain("c.type IN ('fee', 'agasajo')");
        expect(contributionSql).toContain('va.amount - COALESCE(va.fine_amount, 0)');
        expect(contributionSql).not.toContain('internal_transfers');
    });
});
