import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { GroupsService } from '../src/groups/groups.service';
import { LoansService } from '../src/loans/loans.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import { rowsOf } from '../src/capital/group-cash';
import { LEDGER_INTEGRITY_SQL } from '../src/charges/ledger-integrity.service';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';
import type { TimeService } from '../src/time/time.service';

// Bolsas de capital como opción del grupo (docs/ahorro-extra.md §9), contra Postgres real:
// valor inicial por año, se cambia antes del primer movimiento y después queda fija (servicio y trigger).
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Bolsas de capital por grupo contra PostgreSQL real', () => {
    const db = new DatabaseService();
    const queue = { enqueue: jest.fn().mockResolvedValue(true), enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const capital = new CapitalBooksService(db);
    const charges = new ChargesService(db, queue, {} as unknown as HumanizationService, capital);
    const groups = new GroupsService(db, {} as unknown as TimeService, charges);
    const loans = new LoansService(db, queue, capital);

    const newGroup = async (cycleYear: number) => rowsOf<{ id: string; capital_books: boolean }>(await db.query(
        `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, $2, $3) RETURNING id, capital_books`,
        [`bolsas-${randomUUID().slice(0, 8)}`, cycleYear, JSON.stringify({ loans: { enabled: true, interestRate: 2, paymentDayOfMonth: 15, fineType: 'none' } })],
    ))[0];
    const flag = async (id: string) => rowsOf<{ capital_books: boolean }>(await db.query('SELECT capital_books FROM savings_groups WHERE id = $1', [id]))[0].capital_books;

    beforeAll(async () => { await db.onModuleInit(); });
    afterAll(async () => { await db.getPool().end(); });

    it('un grupo creado sin indicarlo la toma del año (regla de antes)', async () => {
        expect((await newGroup(2026)).capital_books).toBe(false);
        expect((await newGroup(2027)).capital_books).toBe(true);
    });

    it('se puede apagar o encender mientras el grupo no tenga movimientos', async () => {
        const g = await newGroup(2028);
        await groups.setCapitalBooks(g.id, false, 'admin');
        expect(await flag(g.id)).toBe(false);
        await groups.setCapitalBooks(g.id, true, 'admin');
        expect(await flag(g.id)).toBe(true);
    });

    it('desde el primer préstamo queda fija, también en la base, y el libro sigue en cero', async () => {
        const g = await newGroup(2028);
        await groups.setCapitalBooks(g.id, false, 'admin');
        const user = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active)
             VALUES ('Lía', 'Prueba', $1, $2, 'x', true) RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `lia-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [g.id, user]);
        // Sin bolsas el préstamo no se financia con nadie (como un grupo 2026).
        const { loanId } = await loans.createLoan({ groupId: g.id, userId: user, amount: 50, interestRate: 2, termMonths: 2, simulatedDate: '2028-03-10T15:00:00Z' });
        expect((await db.query('SELECT 1 FROM capital_fundings WHERE loan_id = $1', [loanId])).rows).toEqual([]);

        await expect(groups.setCapitalBooks(g.id, true, 'admin')).rejects.toThrow('quedan fijas');
        await expect(db.query('UPDATE savings_groups SET capital_books = true WHERE id = $1', [g.id])).rejects.toThrow('quedan fijas');
        // Repetir el mismo valor no es un cambio: se acepta.
        await expect(groups.setCapitalBooks(g.id, false, 'admin')).resolves.toMatchObject({ capitalBooks: false });
        expect(await flag(g.id)).toBe(false);
        const integrity = rowsOf<{ rule: string; id: string }>(await db.query(LEDGER_INTEGRITY_SQL));
        expect(integrity.filter((row) => row.id === loanId)).toEqual([]);
    });
});
