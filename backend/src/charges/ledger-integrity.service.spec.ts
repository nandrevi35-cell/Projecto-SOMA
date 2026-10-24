import { LEDGER_INTEGRITY_SQL, LedgerIntegrityService } from './ledger-integrity.service';

const violation = (rule: string, id: string) => ({ rule, id, detail: 'x' });

describe('LedgerIntegrityService', () => {
    const originalPhone = process.env.ADMIN_WHATSAPP_PHONE;
    afterEach(() => { process.env.ADMIN_WHATSAPP_PHONE = originalPhone; });

    it('solo lee: la consulta no contiene escrituras', () => {
        expect(LEDGER_INTEGRITY_SQL).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE)\b/i);
    });

    it('cubre cada regla del libro de pagos', () => {
        for (const rule of [
            'pagado_distinto_de_asignado', 'multa_distinta_de_asignada', 'pagado_sin_cubrir_base',
            'pendiente_con_dinero', 'parcial_incoherente', 'base_sobrepagada',
            'traspaso_mayor_que_ahorro', 'comprobante_mal_repartido', 'asignacion_entre_grupos',
        ]) expect(LEDGER_INTEGRITY_SQL).toContain(`'${rule}'`);
    });

    it('check() devuelve ok cuando no hay inconsistencias', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
        const service = new LedgerIntegrityService(db, { enqueue: jest.fn() } as any);
        await expect(service.check()).resolves.toEqual({ ok: true, violations: [] });
    });

    it('no avisa cuando todo cuadra', async () => {
        process.env.ADMIN_WHATSAPP_PHONE = '593999999999';
        const db = { query: jest.fn().mockResolvedValue({ rows: [] }) } as any;
        const queue = { enqueue: jest.fn() } as any;
        await new LedgerIntegrityService(db, queue).runNightly();
        expect(db.query).toHaveBeenCalledTimes(1);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('avisa una vez al admin, agrupado por regla, registrando antes en notification_logs', async () => {
        process.env.ADMIN_WHATSAPP_PHONE = '593999999999';
        const db = {
            query: jest.fn()
                .mockResolvedValueOnce({ rows: [violation('base_sobrepagada', 'c1'), violation('base_sobrepagada', 'c2'), violation('pendiente_con_dinero', 'c3')] })
                .mockResolvedValueOnce({ rows: [{ id: 'log-1' }] }),
        } as any;
        const queue = { enqueue: jest.fn() } as any;
        await new LedgerIntegrityService(db, queue).runNightly();

        const [insertSql, params] = db.query.mock.calls[1];
        expect(insertSql).toContain('INSERT INTO notification_logs');
        expect(insertSql).toContain('ON CONFLICT (receipt_key)');
        expect(params[2]).toMatch(/^integrity:\d{4}-\d{2}-\d{2}:[0-9a-f]{64}$/);
        const [phone, text, , options] = queue.enqueue.mock.calls[0];
        expect(phone).toBe('593999999999');
        expect(text).toContain('3 inconsistencia(s)');
        expect(text).toContain('base sobrepagada: 2');
        expect(text).toContain('pendiente con dinero: 1');
        expect(options).toEqual({ priority: 'high', logIds: ['log-1'] });
    });

    it('no repite el aviso si ese mismo conjunto ya se avisó hoy', async () => {
        process.env.ADMIN_WHATSAPP_PHONE = '593999999999';
        const db = {
            query: jest.fn()
                .mockResolvedValueOnce({ rows: [violation('base_sobrepagada', 'c1')] })
                .mockResolvedValueOnce({ rows: [] }),
        } as any;
        const queue = { enqueue: jest.fn() } as any;
        await new LedgerIntegrityService(db, queue).runNightly();
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('sin ADMIN_WHATSAPP_PHONE solo registra, no envía', async () => {
        delete process.env.ADMIN_WHATSAPP_PHONE;
        const db = { query: jest.fn().mockResolvedValueOnce({ rows: [violation('base_sobrepagada', 'c1')] }) } as any;
        const queue = { enqueue: jest.fn() } as any;
        await new LedgerIntegrityService(db, queue).runNightly();
        expect(db.query).toHaveBeenCalledTimes(1);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('un fallo de la base no tumba el proceso', async () => {
        const db = { query: jest.fn().mockRejectedValue(new Error('db caída')) } as any;
        await expect(new LedgerIntegrityService(db, { enqueue: jest.fn() } as any).runNightly()).resolves.toBeUndefined();
    });
});
