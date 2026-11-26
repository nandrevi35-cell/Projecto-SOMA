/**
 * Datos de ejemplo de docs/ahorro-extra.md §6 para ver las pantallas de capital 2027 en local.
 * SOLO para una base desechable (p. ej. PGlite o un Postgres de pruebas): se niega a correr si
 * DB_HOST no es local o si la base ya tiene grupos. Uso (desde backend/):
 *   DB_HOST=127.0.0.1 DB_PORT=54329 DB_USER=postgres DB_PASSWORD=postgres DB_NAME=postgres \
 *   DEMO_PASSWORD_HASH='<bcrypt>' npx ts-node -T scripts/seed-capital-demo.ts
 * Crea el grupo `grupo-ejemplo-2027` con Ana, Beto, Carla y Diego (cédulas 1700000001..4, todos
 * con la contraseña de DEMO_PASSWORD_HASH), sus cuotas y agasajo, depósitos de ahorro extra, el
 * préstamo de $350 a Diego, el chancho de $200 cobrado y un retiro de Ana pendiente.
 */
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { LoansService } from '../src/loans/loans.service';
import { ExtraActivitiesService } from '../src/extra-activities/extra-activities.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import { ExtraSavingsService } from '../src/capital/extra-savings.service';
import { rowsOf } from '../src/capital/group-cash';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

async function main() {
    if (!['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '')) throw new Error('Solo para una base local desechable');
    const hash = process.env.DEMO_PASSWORD_HASH;
    if (!hash) throw new Error('Falta DEMO_PASSWORD_HASH');
    const db = new DatabaseService();
    await db.onModuleInit();
    const existing = rowsOf<{ n: string }>(await db.query('SELECT count(*)::text AS n FROM savings_groups'));
    if (existing[0].n !== '0') throw new Error('La base ya tiene grupos: este script es solo para una base vacía');

    const queue = { enqueue: () => Promise.resolve(true), enqueueMedia: () => Promise.resolve(true) } as unknown as NotificationQueueService;
    const capital = new CapitalBooksService(db);
    const charges = new ChargesService(db, queue, {} as HumanizationService, capital);
    const loans = new LoansService(db, queue, capital);
    const activities = new ExtraActivitiesService(db, capital);
    const extra = new ExtraSavingsService(db, charges, capital, queue);

    const config = {
        fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'fixed', fineAmount: 2 },
        agasajo: { enabled: true, amount: 60, months: 10, fineType: 'none' },
        loans: { enabled: true, interestRate: 2, paymentDayOfMonth: 15, fineType: 'none' },
        extraActivity: { enabled: true, fineType: 'none' },
        extraSavings: { enabled: true, depositsPaused: false, minDeposit: 20, lastDepositMonth: 11, targetExtraPercent: 25, targetAgasajoPercent: 50 },
    };
    const groupId = rowsOf<{ id: string }>(await db.query(
        `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ('Grupo de ejemplo 2027', 'grupo-ejemplo-2027', 2027, $1) RETURNING id`,
        [JSON.stringify(config)],
    ))[0].id;
    const people = [['Ana', 'Pérez'], ['Beto', 'Ramírez'], ['Carla', 'Mora'], ['Diego', 'Vélez']] as const;
    const ids: Record<string, string> = {};
    for (const [i, [first, last]] of people.entries()) {
        ids[first] = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, whatsapp_verified, password_set_at, telefono)
             VALUES ($1, $2, $3, $4, $5, true, true, NOW(), NULL) RETURNING id`,
            [first, last, `170000000${i + 1}`, `${first.toLowerCase()}@demo.local`, hash],
        ))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [groupId, ids[first]]);
    }
    const pay = async (userId: string, type: string, amount: number, period: string, paidAt: string) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
             VALUES ($1, $2, $3, $4, '2027-12-16T04:59:59Z', $5, 'pending') RETURNING id`,
            [groupId, userId, type, amount, period],
        ))[0].id;
        await charges.processBatchPayment({ charges: [{ id, amount }], notes: '', paidAt, groupId });
    };
    for (const [first] of people) {
        for (const m of ['01', '02', '03']) await pay(ids[first], 'fee', 20, `2027-${m}`, `2027-${m}-05T15:00:00Z`);
        if (first !== 'Diego') await pay(ids[first], 'agasajo', 60, '2027-01', '2027-01-20T15:00:00Z');
    }
    await extra.registerDeposit(groupId, { userId: ids.Ana, amount: 200, paidAt: '2027-03-20T15:00:00Z', bankName: 'Pichincha', transactionId: 'DEMO-001' });
    await extra.registerDeposit(groupId, { userId: ids.Ana, amount: 100, paidAt: '2027-03-25T15:00:00Z', bankName: 'Pichincha', transactionId: 'DEMO-002' });
    await extra.registerDeposit(groupId, { userId: ids.Beto, amount: 50, paidAt: '2027-03-22T15:00:00Z' });
    await loans.createLoan({ groupId, userId: ids.Diego, amount: 350, interestRate: 2, termMonths: 5, simulatedDate: '2027-04-10T15:00:00Z' });
    const { activityId } = await activities.createActivity({
        groupId, name: 'Chancho', unitLabel: 'lb', termMonths: 1, paymentDeadlineDay: 15, investmentCost: 200,
        assignments: [{ memberId: ids.Ana, quantity: 40, pricePerUnit: 3 }, { memberId: ids.Beto, quantity: 30, pricePerUnit: 3 }, { memberId: ids.Carla, quantity: 30, pricePerUnit: 3 }],
        simulatedDate: '2027-04-12T15:00:00Z',
    });
    for (const sale of rowsOf<{ id: string; amount: number }>(await db.query(`SELECT id, amount::float AS amount FROM charges WHERE activity_id = $1`, [activityId]))) {
        await charges.processBatchPayment({ charges: [{ id: sale.id, amount: sale.amount }], notes: '', paidAt: '2027-05-10T15:00:00Z', groupId });
    }
    await extra.requestWithdrawal(ids.Ana, groupId, { amount: 280, reason: 'Matrícula del colegio' });
    console.log('Grupo de ejemplo creado:', groupId);
    await db.getPool().end();
}

main().catch((e) => { console.error(e); process.exit(1); });
