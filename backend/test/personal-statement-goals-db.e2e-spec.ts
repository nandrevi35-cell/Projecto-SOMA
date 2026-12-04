import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { rowsOf } from '../src/capital/group-cash';
import type { ChargesReportsService } from '../src/charges/charges-reports.service';
import { PersonalManagementService } from '../src/personal-management/personal-management.service';
import { PersonalGoalsService } from '../src/personal-management/personal-goals.service';

// Gestión personal contra el esquema real: el estado de cuenta trae el saldo que dejó cada
// movimiento (suma acumulada sobre todo el historial, también para un mes pasado) y las metas de
// ahorro nunca apartan más de lo que hay, ni siquiera con dos aportes a la vez.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Gestión personal: estado de cuenta y metas (Postgres real)', () => {
    const db = new DatabaseService();
    const goals = new PersonalGoalsService(db);
    const service = new PersonalManagementService(db, {} as unknown as ChargesReportsService, undefined, undefined, goals);
    let userId: string;

    beforeAll(async () => {
        await db.onModuleInit();
        userId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
             VALUES ('Rosa', 'Prueba', $1, $2, 'x', true, '0991234567') RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `rosa-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await service.createProfile(userId, { openingBalance: 100, openingBalanceDate: '2026-01-01' });
        const tx = (kind: 'income' | 'expense', amount: number, occurredOn: string, description: string) =>
            service.createTransaction(userId, { kind, amount, occurredOn, description }, 'prueba');
        await tx('income', 50, '2026-01-05', 'Sueldo');
        await tx('expense', 20.1, '2026-01-05', 'Mercado');
        await tx('expense', 9.95, '2026-01-20', 'Internet');
        await tx('income', 5, '2026-02-01', 'Venta');
    });
    afterAll(async () => { await db.getPool().end(); });

    type Row = { description: string; balance_after: string };
    const dashboardOf = async (month?: string) => (await service.getDashboard(userId, month)) as unknown as {
        transactions: Row[]; statement: { month_start: string; month_end: string }; balance_history: { date: string; balance: string }[];
        summary: { personal_balance: number }; goals: { totalSaved: number; free: number };
    };

    it('cada movimiento del mes trae el saldo que dejó, y el mes su saldo al empezar y al cerrar', async () => {
        const dashboard = await dashboardOf('2026-01');
        expect(dashboard.transactions.map((t) => [t.description, Number(t.balance_after)])).toEqual([
            ['Internet', 119.95],
            ['Mercado', 129.9],
            ['Sueldo', 150],
        ]);
        expect(Number(dashboard.statement.month_start)).toBe(100);
        expect(Number(dashboard.statement.month_end)).toBe(119.95);

        const february = await dashboardOf('2026-02');
        expect(Number(february.statement.month_start)).toBe(119.95);
        expect(Number(february.transactions[0].balance_after)).toBe(124.95);
        expect(february.summary.personal_balance).toBe(124.95);
    });

    it('la historia del saldo cierra en el saldo de hoy', async () => {
        const dashboard = await dashboardOf();
        expect(Number(dashboard.balance_history.at(-1)!.balance)).toBe(124.95);
    });

    it('no se puede apartar más que el dinero libre, ni sacar más de lo apartado', async () => {
        const goal = await goals.create(userId, { name: 'Moto', targetAmount: 100 }, 'prueba');
        await goals.move(userId, goal.id, { kind: 'deposit', amount: 100 }, 'prueba');
        await expect(goals.move(userId, goal.id, { kind: 'deposit', amount: 25 }, 'prueba')).rejects.toThrow(/No alcanza/);
        await expect(goals.move(userId, goal.id, { kind: 'withdrawal', amount: 100.01 }, 'prueba')).rejects.toThrow(/solo tiene/);

        const listed = await goals.listForDashboard(userId, 124.95);
        expect(listed).toMatchObject({ totalSaved: 100, free: 24.95, shortfall: 0 });
        expect(listed.goals[0].plan).toMatchObject({ saved: 100, achieved: true });

        // Dos aportes de 20 a la vez con 24,95 libres: el candado del perfil deja pasar solo uno.
        const other = await goals.create(userId, { name: 'Regalos', targetAmount: 40 }, 'prueba');
        const results = await Promise.allSettled([
            goals.move(userId, other.id, { kind: 'deposit', amount: 20 }, 'prueba'),
            goals.move(userId, other.id, { kind: 'deposit', amount: 20 }, 'prueba'),
        ]);
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

        // Archivar libera lo apartado con un retiro registrado.
        expect(await goals.archive(userId, goal.id, 'prueba')).toMatchObject({ released: 100 });
        const after = await goals.listForDashboard(userId, 124.95);
        expect(after.goals.map((g) => g.name)).toEqual(['Regalos']);
        expect(after.totalSaved).toBe(20);
    });

    it('apartar no cambia el saldo personal', async () => {
        const dashboard = await dashboardOf();
        expect(dashboard.summary.personal_balance).toBe(124.95);
        expect(dashboard.goals).toMatchObject({ totalSaved: 20, free: 104.95 });
    });
});
