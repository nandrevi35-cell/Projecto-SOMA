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
