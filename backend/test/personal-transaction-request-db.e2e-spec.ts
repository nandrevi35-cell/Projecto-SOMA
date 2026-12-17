import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { rowsOf } from '../src/capital/group-cash';
import type { ChargesReportsService } from '../src/charges/charges-reports.service';
import { PersonalManagementService } from '../src/personal-management/personal-management.service';

// Un movimiento anotado sin internet en la app llega con su `requestId` (docs/app-sin-internet.md):
// si el celular lo manda dos veces (la primera respuesta se perdió), queda uno solo, también si los
// dos envíos llegan a la vez.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Gestión personal: movimiento con requestId (Postgres real)', () => {
    const db = new DatabaseService();
    const service = new PersonalManagementService(db, {} as unknown as ChargesReportsService);
    let userId: string;

    beforeAll(async () => {
        await db.onModuleInit();
        userId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
             VALUES ('Luis', 'Prueba', $1, $2, 'x', true, '0991234568') RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `luis-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await service.createProfile(userId, { openingBalance: 100, openingBalanceDate: '2026-01-01' });
    });
    afterAll(async () => { await db.getPool().end(); });

    const count = async () => Number(rowsOf<{ n: string }>(await db.query('SELECT COUNT(*) AS n FROM personal_transactions WHERE user_id = $1', [userId]))[0].n);

    it('el mismo requestId no duplica el movimiento', async () => {
        const requestId = randomUUID();
        const body = { kind: 'expense' as const, amount: 12.5, occurredOn: '2026-03-02', description: 'Almuerzo', requestId };
        const first = await service.createTransaction(userId, body, 'prueba');
        const again = await service.createTransaction(userId, body, 'prueba');
        expect(again.id).toBe(first.id);
        expect(await count()).toBe(1);
    });

    it('dos envíos a la vez dejan uno solo', async () => {
        const requestId = randomUUID();
        const body = { kind: 'income' as const, amount: 30, occurredOn: '2026-03-03', description: 'Venta', requestId };
        const [a, b] = await Promise.all([service.createTransaction(userId, body, 'prueba'), service.createTransaction(userId, body, 'prueba')]);
        expect(a.id).toBe(b.id);
        expect(await count()).toBe(2);
    });

    it('sin requestId se crea como siempre', async () => {
        await service.createTransaction(userId, { kind: 'expense', amount: 1, occurredOn: '2026-03-04', description: 'Pan' }, 'prueba');
        await service.createTransaction(userId, { kind: 'expense', amount: 1, occurredOn: '2026-03-04', description: 'Pan' }, 'prueba');
        expect(await count()).toBe(4);
    });
});
