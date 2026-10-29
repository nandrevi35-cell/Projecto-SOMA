import type { DatabaseService } from '../database.service';
import { PersonalPlansService } from './personal-plans.service';

const asDb = (db: object) => db as unknown as DatabaseService;

function makeClient(status = 'planned') {
    const query = jest.fn((sql: string, ...params: unknown[]) => {
        void params;
        if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return Promise.resolve({ rows: [], rowCount: 0 });
        if (sql.includes('FROM personal_plans') && sql.includes('FOR UPDATE')) {
            return Promise.resolve({ rows: [{ id: 'plan-1', status, kind: 'expense', amount: '300.00', planned_on: '2026-11-30', description: 'Matrícula', category_id: 'cat-1' }], rowCount: 1 });
        }
        if (sql.includes('INSERT INTO personal_transactions')) return Promise.resolve({ rows: [{ id: 'tx-1' }], rowCount: 1 });
        if (sql.includes('UPDATE personal_plans')) return Promise.resolve({ rows: [], rowCount: 1 });
        throw new Error(`Consulta inesperada: ${sql}`);
    });
    return { query, release: jest.fn() };
}

const inserts = (client: ReturnType<typeof makeClient>) => client.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO personal_transactions'));

describe('PersonalPlansService.complete', () => {
    it('registra el movimiento real con el monto planificado y lo enlaza a la planificación', async () => {
        const client = makeClient();
        const service = new PersonalPlansService(asDb({ getClient: jest.fn().mockResolvedValue(client) }));

        await expect(service.complete('user-1', 'plan-1', { occurredOn: '2026-10-01' }, 'admin-1')).resolves.toEqual({ success: true, transaction_id: 'tx-1' });

        expect(inserts(client)).toHaveLength(1);
        expect(inserts(client)[0][1]).toEqual(['user-1', 'cat-1', 'expense', 300, '2026-10-01', 'Matrícula', 'Planificado para el 2026-11-30', 'admin-1']);
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining("SET status = 'completed', transaction_id = $2"), ['plan-1', 'tx-1', 'admin-1']);
        expect(client.query).toHaveBeenCalledWith('COMMIT');
    });

    it('usa el monto real cuando difiere del planificado', async () => {
        const client = makeClient();
        const service = new PersonalPlansService(asDb({ getClient: jest.fn().mockResolvedValue(client) }));

        await service.complete('user-1', 'plan-1', { amount: 287.5, occurredOn: '2026-10-01', notes: 'Con descuento' }, 'admin-1');

        expect(inserts(client)[0][1]).toEqual(expect.arrayContaining([287.5, 'Con descuento · Planificado para el 2026-11-30']));
    });

    it('un segundo intento sobre una planificación ya cumplida no registra otro movimiento', async () => {
        const client = makeClient('completed');
        const service = new PersonalPlansService(asDb({ getClient: jest.fn().mockResolvedValue(client) }));

        await expect(service.complete('user-1', 'plan-1', {}, 'admin-1')).rejects.toThrow('ya fue cumplida o cancelada');

        expect(inserts(client)).toHaveLength(0);
        expect(client.query).toHaveBeenCalledWith('ROLLBACK');
        expect(client.release).toHaveBeenCalled();
    });

    it('rechaza una fecha real futura sin abrir la transacción', async () => {
        const getClient = jest.fn();
        const service = new PersonalPlansService(asDb({ getClient }));

        await expect(service.complete('user-1', 'plan-1', { occurredOn: '2999-01-01' }, 'admin-1')).rejects.toThrow('no puede estar en el futuro');
        expect(getClient).not.toHaveBeenCalled();
    });
});

describe('PersonalPlansService.cancel / update', () => {
    it('solo cancela lo que sigue planificado', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }) };
        const service = new PersonalPlansService(asDb(db));
        await expect(service.cancel('user-1', 'plan-1', 'admin-1')).rejects.toThrow('ya fue cumplida, cancelada');
        expect(db.query).toHaveBeenCalledWith(expect.stringContaining("status = 'planned'"), ['plan-1', 'user-1', 'admin-1']);
    });

    it('rechaza una fecha planificada a más de unos 5 años', async () => {
        const db = { query: jest.fn().mockResolvedValue({ rows: [{}], rowCount: 1 }) };
        const service = new PersonalPlansService(asDb(db));
        await expect(service.create('user-1', { kind: 'expense', amount: 10, plannedOn: '2040-01-01', description: 'Lejos' }, 'admin-1')).rejects.toThrow('demasiado lejos');
    });
});
