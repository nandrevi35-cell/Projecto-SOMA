import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { rowsOf } from '../src/capital/group-cash';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import { PersonalReminderService } from '../src/notifications/personal-reminder.service';

// Los gastos planificados avisan por WhatsApp como un pago por realizar: el día 1 del mes (los de
// ese mes y los atrasados que siguen planificados) y el mismo día planificado. Nunca un ingreso, uno
// cumplido o uno cancelado, y nunca dos veces el mismo día.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Avisos de gastos planificados (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn<Promise<boolean>, [string, string, ...unknown[]]>().mockResolvedValue(true);
    const service = new PersonalReminderService(db, { enqueue } as unknown as NotificationQueueService);
    const phone = `09${String(Math.floor(1e7 + Math.random() * 9e7))}`;
    let userId: string;

    const runOn = async (day: string) => {
        jest.spyOn(service as unknown as { ecuadorDateKey: () => string }, 'ecuadorDateKey').mockReturnValue(day);
        enqueue.mockClear();
        await service.sendDueReminders();
        return enqueue.mock.calls.filter((call) => call[0] === phone).map((call) => String(call[1]));
    };

    beforeAll(async () => {
        await db.onModuleInit();
        userId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
             VALUES ('Rosa', 'Prueba', $1, $2, 'x', true, $3) RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `rosa-${randomUUID().slice(0, 8)}@test.local`, phone],
        ))[0].id;
        await db.query(`INSERT INTO personal_profiles (user_id, opening_balance, opening_balance_date) VALUES ($1, 500, '2026-01-01')`, [userId]);
        const plan = (kind: string, amount: number, on: string, description: string, status = 'planned') => db.query(
            `INSERT INTO personal_plans (user_id, kind, amount, planned_on, description, status) VALUES ($1, $2, $3, $4, $5, $6)`,
            [userId, kind, amount, on, description, status],
        );
        await plan('expense', 35.21, '2026-12-30', 'Zapatos');
        await plan('expense', 12, '2026-12-15', 'Cena de fin de año');
        await plan('expense', 80, '2027-01-20', 'Matrícula');
        await plan('expense', 15, '2027-02-03', 'Seguro');
        await plan('income', 200, '2026-12-30', 'Décimo tercero');
        await plan('expense', 9, '2026-12-30', 'Cancelado', 'cancelled');
    });
    afterAll(async () => { await db.getPool().end(); });

    it('el día planificado avisa solo de los gastos de ese día', async () => {
        const [message, ...rest] = await runOn('2026-12-30');
        expect(rest).toEqual([]);
        expect(message).toContain('*Pagos para revisar hoy*');
        expect(message).toContain('• Zapatos: $35.21 · planificado para el 30/12/2026');
        expect(message).not.toMatch(/Décimo|Cancelado|Cena|Matrícula/);
    });

    it('no repite el aviso el mismo día', async () => {
        expect(await runOn('2026-12-30')).toEqual([]);
    });

    it('un día sin nada planificado no manda nada', async () => {
        expect(await runOn('2026-12-31')).toEqual([]);
    });

    it('el día 1 resume los del mes y los atrasados que siguen planificados', async () => {
        const [message] = await runOn('2027-01-01');
        expect(message).toContain('*Por pagar este mes*');
        expect(message).toContain('Zapatos: $35.21');
        expect(message).toContain('Cena de fin de año: $12.00');
        expect(message).toContain('Matrícula: $80.00 · planificado para el 20/1/2027');
        expect(message).not.toContain('Seguro');
        expect(message).toContain('Total de pagos incluidos: $127.21');
    });

    it('cancelado deja de avisar', async () => {
        await db.query(`UPDATE personal_plans SET status = 'cancelled' WHERE user_id = $1 AND description = 'Matrícula'`, [userId]);
        expect(await runOn('2027-01-20')).toEqual([]);
    });
});
