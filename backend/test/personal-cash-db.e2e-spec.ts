import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { rowsOf } from '../src/capital/group-cash';
import type { ChargesReportsService } from '../src/charges/charges-reports.service';
import { PersonalManagementService } from '../src/personal-management/personal-management.service';
import { PersonalGoalsService } from '../src/personal-management/personal-goals.service';

// Efectivo en la gestión personal contra el esquema real (docs/efectivo.md): banco y efectivo
// llevan cada uno su saldo, retirar/depositar no son ingreso ni gasto, no se deposita más
// efectivo del que hay, el reenvío de un traspaso no lo duplica y las metas ven los dos.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

describeDb('Gestión personal: efectivo (Postgres real)', () => {
    const db = new DatabaseService();
    const goals = new PersonalGoalsService(db);
    const service = new PersonalManagementService(db, {} as unknown as ChargesReportsService, undefined, undefined, goals);
    let userId: string;

    type Tx = { description: string; account: string; balance_after: string; transfer_id: string | null };
    const dashboard = async () => (await service.getDashboard(userId)) as unknown as {
        transactions: Tx[]; summary: { income: string; expense: string; bank_balance: number; cash_balance: number; personal_balance: number; cash_enabled: boolean };
        cash_statement: { month_start: string; month_end: string } | null; statement: { month_end: string };
    };

    beforeAll(async () => {
        await db.onModuleInit();
        userId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
             VALUES ('Lucía', 'Efectivo', $1, $2, 'x', true, '0991234500') RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `lucia-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await service.createProfile(userId, { openingBalance: 500, openingBalanceDate: '2026-01-01' });
    });
    afterAll(async () => { await db.getPool().end(); });

    it('sin activar el efectivo no se anota nada en efectivo', async () => {
        await expect(service.createTransaction(userId, { kind: 'expense', amount: 5, occurredOn: today, description: 'Pan', account: 'cash' }, 'prueba'))
            .rejects.toThrow(/activa el efectivo/);
        expect((await dashboard()).summary).toMatchObject({ cash_enabled: false, cash_balance: 0, personal_balance: 500 });
    });

    it('cada cuenta con su saldo; retirar y depositar mueven dinero sin ser ingreso ni gasto', async () => {
        await service.setCash(userId, { enabled: true, openingAmount: 40 });
        await service.createTransaction(userId, { kind: 'expense', amount: 12.5, occurredOn: today, description: 'Mercado', account: 'cash' }, 'prueba');
        await service.createTransaction(userId, { kind: 'expense', amount: 30, occurredOn: today, description: 'Luz' }, 'prueba');
        await service.cashTransfer(userId, { direction: 'withdraw', amount: 100, occurredOn: today }, 'prueba');
        await service.cashTransfer(userId, { direction: 'deposit', amount: 27.5, occurredOn: today }, 'prueba');

        const view = await dashboard();
        // Banco: 500 − 30 − 100 + 27,50 = 397,50. Efectivo: 40 − 12,50 + 100 − 27,50 = 100.
        expect(view.summary).toMatchObject({ bank_balance: 397.5, cash_balance: 100, personal_balance: 497.5, cash_enabled: true });
        expect(Number(view.summary.expense)).toBe(42.5);
        expect(Number(view.summary.income)).toBe(0);
        expect(Number(view.statement.month_end)).toBe(397.5);
        expect(Number(view.cash_statement!.month_end)).toBe(100);
        const lastCash = view.transactions.find((t) => t.account === 'cash');
        expect(Number(lastCash!.balance_after)).toBe(100);
        const transfers = view.transactions.filter((t) => t.transfer_id);
        expect(transfers).toHaveLength(4);
        expect(new Set(transfers.map((t) => t.transfer_id)).size).toBe(2);
    });

    it('no se deposita más efectivo del que hay, y un reenvío no duplica el traspaso', async () => {
        await expect(service.cashTransfer(userId, { direction: 'deposit', amount: 100.01, occurredOn: today }, 'prueba')).rejects.toThrow(/Solo tienes \$100.00/);
        const requestId = randomUUID();
        const first = await service.cashTransfer(userId, { direction: 'deposit', amount: 10, occurredOn: today, requestId }, 'prueba');
        const again = await service.cashTransfer(userId, { direction: 'deposit', amount: 10, occurredOn: today, requestId }, 'prueba');
        expect(again.transfer_id).toBe(first.transfer_id);
        expect((await dashboard()).summary).toMatchObject({ bank_balance: 407.5, cash_balance: 90 });
    });

    it('las metas apartan del banco y del efectivo; el efectivo se quita solo cuando no queda', async () => {
        const goal = await goals.create(userId, { name: 'Viaje', targetAmount: 600 }, 'prueba');
        await goals.move(userId, goal.id, { kind: 'deposit', amount: 497.5 }, 'prueba');
        await expect(goals.move(userId, goal.id, { kind: 'deposit', amount: 0.01 }, 'prueba')).rejects.toThrow(/No alcanza/);

        await expect(service.setCash(userId, { enabled: false })).rejects.toThrow(/Todavía tienes \$90.00/);
        await service.cashTransfer(userId, { direction: 'deposit', amount: 90, occurredOn: today }, 'prueba');
        await expect(service.setCash(userId, { enabled: false })).resolves.toMatchObject({ cash_enabled: false });
    });
});
