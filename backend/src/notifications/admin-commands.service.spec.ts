import { AdminCommandsService } from './admin-commands.service';

const ADMIN_LOCAL = '0968880017';
const ADMIN_INTL = '593968880017';

function chargeRow(overrides: Partial<{
    user_id: string; type: string; status: string; amount: string; paid_amount: string | null;
    fine_amount: string | null; due_date: string; interest_waived: boolean;
    first_name: string; second_name: string; group_id: string; group_name: string; modules_config: any;
    member_status: string;
}> = {}) {
    return {
        user_id: 'user-1',
        type: 'fee',
        status: 'pending',
        amount: '20.00',
        paid_amount: '0',
        fine_amount: '0',
        due_date: '2026-08-15T23:59:59.999Z',
        interest_waived: false,
        first_name: 'Johanna',
        second_name: 'Ponce',
        group_id: 'group-1',
        group_name: 'Grupo de ahorro y crédito 2026',
        modules_config: {},
        ...overrides,
    };
}

function makeDb(overrides: Partial<{ chargeRows: any[] }> = {}) {
    const query = jest.fn().mockImplementation((sql: string) => {
        if (sql.includes('FROM charges c') && sql.includes('JOIN savings_groups g')) {
            return Promise.resolve({ rows: overrides.chargeRows ?? [chargeRow()] });
        }
        if (sql.includes('INSERT INTO notification_logs')) {
            return Promise.resolve({ rows: [{ id: 'log-1' }] });
        }
        if (sql.includes('UPDATE notification_logs')) {
            return Promise.resolve({ rows: [] });
        }
        throw new Error(`Unexpected query: ${sql}`);
    });
    return { query } as any;
}

function makeQueue() {
    return { enqueue: jest.fn() } as any;
}

describe('AdminCommandsService.tryHandle', () => {
    const OLD_ENV = process.env;
    beforeEach(() => {
        process.env = { ...OLD_ENV, ADMIN_WHATSAPP_PHONE: ADMIN_LOCAL };
    });
    afterAll(() => {
        process.env = OLD_ENV;
    });

    it('ignora un mensaje de un teléfono que no es el del admin, aunque diga "Pendientes"', async () => {
        const db = makeDb();
        const queue = makeQueue();
        const service = new AdminCommandsService(db, queue);

        const handled = await service.tryHandle('593999999999', 'Pendientes');

        expect(handled).toBe(false);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('ignora un texto que no matchea ningún comando conocido, aunque venga del admin', async () => {
        const db = makeDb();
        const queue = makeQueue();
        const service = new AdminCommandsService(db, queue);

        const handled = await service.tryHandle(ADMIN_INTL, 'hola como estas');

        expect(handled).toBe(false);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('no responde nada si ADMIN_WHATSAPP_PHONE no está configurado', async () => {
        delete process.env.ADMIN_WHATSAPP_PHONE;
        const db = makeDb();
        const queue = makeQueue();
        const service = new AdminCommandsService(db, queue);

        const handled = await service.tryHandle(ADMIN_INTL, 'Pendientes');

        expect(handled).toBe(false);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('reconoce "pendientes" sin importar mayúsculas/tildes, desde el teléfono del admin en formato internacional', async () => {
        const db = makeDb();
        const queue = makeQueue();
        const service = new AdminCommandsService(db, queue);

        const handled = await service.tryHandle(ADMIN_INTL, '  PENDIÉNTES  ');

        expect(handled).toBe(true);
        expect(queue.enqueue).toHaveBeenCalledTimes(1);
        const [phone, , , options] = queue.enqueue.mock.calls[0];
        expect(phone).toBe(ADMIN_INTL);
        expect(options).toMatchObject({ priority: 'high',logIds:['log-1'] });
    });

    it('suma el pendiente real (base - pagado) por socio y arma el total del mes', async () => {
        const db = makeDb({
            chargeRows: [
                chargeRow({ user_id: 'user-1', first_name: 'Johanna', second_name: 'Ponce', amount: '20.00', paid_amount: '0' }),
                chargeRow({ user_id: 'user-1', first_name: 'Johanna', second_name: 'Ponce', type: 'adminFee', amount: '0.50', paid_amount: '0' }),
                chargeRow({ user_id: 'user-2', first_name: 'Milton', second_name: 'Cedeño', amount: '100.00', paid_amount: '23.62' }),
            ],
        });
        const queue = makeQueue();
        const service = new AdminCommandsService(db, queue);

        await service.tryHandle(ADMIN_INTL, 'pendientes');

        const [, message] = queue.enqueue.mock.calls[0];
        expect(message).toContain('Johanna Ponce — $20.50'); // 20.00 + 0.50
        expect(message).toContain('Milton Cedeño — $76.38'); // 100.00 - 23.62
        expect(message).toContain('Total: $96.88 (2 personas)'); // 20.50 + 76.38
    });

    it('suma lo atrasado de meses anteriores, no solo el mes actual, y marca al suspendido', async () => {
        // Caso real (7 dic 2026): préstamo con septiembre a medias y octubre a diciembre sin pagar.
        const capital = { user_id: 'user-2', first_name: 'Milton', second_name: 'Cedeño', type: 'loan_capital', member_status: 'suspended' };
        const db = makeDb({
            chargeRows: [
                chargeRow({ ...capital, amount: '100.00', paid_amount: '93.62', status: 'partial', due_date: '2026-09-16T04:59:59.999Z' }),
                chargeRow({ ...capital, amount: '100.00', due_date: '2026-10-16T04:59:59.999Z' }),
                chargeRow({ ...capital, amount: '100.00', due_date: '2026-11-16T04:59:59.999Z' }),
                chargeRow({ ...capital, amount: '100.00', due_date: '2026-12-16T04:59:59.999Z' }),
            ],
        });
        const queue = makeQueue() as { enqueue: jest.Mock };
        await new AdminCommandsService(db as never, queue as never).tryHandle(ADMIN_INTL, 'pendientes');

        const message = String((queue.enqueue.mock.calls as Array<[string, string]>)[0][1]);
        expect(message).toContain('Milton Cedeño (suspendido) — $306.38');
        expect(message).toContain('(este mes y lo atrasado)');
        // La consulta pide todo hasta el mes actual, no solo ese mes.
        const sql = String(((db as { query: jest.Mock }).query.mock.calls as Array<[string]>).find(([q]) => q.includes('FROM charges c'))?.[0]);
        expect(sql).toContain('c.period <= $1');
    });

    it('no cuenta un cargo con interest_waived aunque esté vencido (nunca genera multa viva)', async () => {
        const db = makeDb({
            chargeRows: [chargeRow({
                type: 'loan_interest', amount: '15.00', paid_amount: '0',
                due_date: '2020-01-01T23:59:59.999Z', interest_waived: true,
            })],
        });
        const queue = makeQueue();
        const service = new AdminCommandsService(db, queue);

        await service.tryHandle(ADMIN_INTL, 'pendientes');

        const [, message] = queue.enqueue.mock.calls[0];
        expect(message).toContain('$15.00'); // solo la base, sin multa encima
        expect(message).not.toContain('$15.00 +');
    });

    it('si nadie tiene pendientes este mes, avisa que no hay nada en vez de mandar una lista vacía', async () => {
        const db = makeDb({ chargeRows: [] });
        const queue = makeQueue();
        const service = new AdminCommandsService(db, queue);

        await service.tryHandle(ADMIN_INTL, 'pendientes');

        const [, message] = queue.enqueue.mock.calls[0];
        expect(message).toContain('Nadie tiene valores pendientes');
    });

    it('agrupa por grupo cuando hay socios pendientes en más de un grupo', async () => {
        const db = makeDb({
            chargeRows: [
                chargeRow({ user_id: 'user-1', group_id: 'group-1', group_name: 'Grupo A', first_name: 'Ana', second_name: 'Ruiz' }),
                chargeRow({ user_id: 'user-2', group_id: 'group-2', group_name: 'Grupo B', first_name: 'Beto', second_name: 'Soto' }),
            ],
        });
        const queue = makeQueue();
        const service = new AdminCommandsService(db, queue);

        await service.tryHandle(ADMIN_INTL, 'pendientes');

        const [, message] = queue.enqueue.mock.calls[0];
        expect(message).toContain('*Grupo A*');
        expect(message).toContain('*Grupo B*');
    });
});
