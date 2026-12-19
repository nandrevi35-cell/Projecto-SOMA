/**
 * Datos de prueba para la copia local de SOMA con la que se trabaja la app en el emulador
 * (docs/copia-local.md). SOLO para una base local desechable: se niega a correr si DB_HOST no es
 * local o si la base ya tiene grupos. Uso (desde backend/):
 *   DB_HOST=127.0.0.1 DB_PORT=5433 DB_USER=soma DB_PASSWORD=local DB_NAME=soma_local \
 *   DEMO_PASSWORD_HASH='<bcrypt>' npx ts-node -T scripts/seed-local-app.ts
 *
 * Crea un grupo 2026 como el real (cuota $20 el 15, gestión $0,50, agasajo, préstamos al 2 %)
 * con seis socios que pagan distinto (al día, atrasados, con préstamo a medio pagar), el grupo
 * 2027 con sus valores de enero, y las finanzas personales de Ana con algunos movimientos.
 * Todas las cuentas usan la contraseña de DEMO_PASSWORD_HASH. Los teléfonos son ficticios (0900000001…6): la copia
 * apunta WhatsApp a un puerto muerto y los mensajes (como el código para vincular) se leen en notification_deliveries.
 */
import { DatabaseService } from '../src/database.service';
import { ChargesService } from '../src/charges/charges.service';
import { LoansService } from '../src/loans/loans.service';
import { CapitalBooksService } from '../src/capital/capital-books.service';
import { rowsOf } from '../src/capital/group-cash';
import { groupDueDate } from '../src/groups/group-config';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { HumanizationService } from '../src/humanization/humanization.service';

type Person = { key: string; first: string; middle: string; last: string; secondLast: string; cedula: string; sexo: 'F' | 'M'; birth: string };
const PEOPLE: Person[] = [
    { key: 'ana', first: 'Ana', middle: 'Lucía', last: 'Pérez', secondLast: 'Mora', cedula: '1700000001', sexo: 'F', birth: '1990-03-12' },
    { key: 'beto', first: 'Alberto', middle: 'José', last: 'Ramírez', secondLast: 'León', cedula: '1700000002', sexo: 'M', birth: '1985-07-02' },
    { key: 'carla', first: 'Carla', middle: 'Andrea', last: 'Mora', secondLast: 'Vega', cedula: '1700000003', sexo: 'F', birth: '1993-12-17' },
    { key: 'diego', first: 'Diego', middle: 'Esteban', last: 'Vélez', secondLast: 'Paz', cedula: '1700000004', sexo: 'M', birth: '1979-01-25' },
    { key: 'elena', first: 'Elena', middle: 'María', last: 'Torres', secondLast: 'Ruiz', cedula: '1700000005', sexo: 'F', birth: '2000-05-30' },
    { key: 'fabian', first: 'Fabián', middle: 'Andrés', last: 'Castro', secondLast: 'Ortiz', cedula: '1700000006', sexo: 'M', birth: '1988-09-09' },
];

// Último mes de cuota pagado por cada socio (2026): los demás meses quedan pendientes, con su multa.
const PAID_UNTIL: Record<string, number> = { ana: 12, beto: 11, carla: 11, diego: 8, elena: 10, fabian: 6 };

const CONFIG = {
    fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'fixed', fineAmount: 2, skipDecember: true },
    adminFee: { enabled: true, amount: 0.5, paymentDayOfMonth: 15, fineType: 'none' },
    agasajo: { enabled: true, amount: 60, months: 4, fineType: 'none' },
    loans: { enabled: true, interestRate: 2, paymentDayOfMonth: 15, fineType: 'none', maxAmount: 1500 },
};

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

    const ids: Record<string, string> = {};
    for (const p of PEOPLE) {
        ids[p.key] = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, middle_name, second_name, second_last_name, cedula, email, password, sexo, fecha_nacimiento,
                                is_active, whatsapp_verified, password_set_at, telefono)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, true, NOW(), $10) RETURNING id`,
            [p.first, p.middle, p.last, p.secondLast, p.cedula, `${p.key}@demo.local`, hash, p.sexo, p.birth, `09${p.cedula.slice(2)}`],
        ))[0].id;
    }

    const group = async (name: string, slug: string, year: number) => {
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $2, $3, $4) RETURNING id`,
            [name, slug, year, JSON.stringify(CONFIG)],
        ))[0].id;
        for (const p of PEOPLE) await db.query('INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, $3)', [id, ids[p.key], `${year}-01-01`]);
        return id;
    };
    const charge = async (groupId: string, userId: string, type: string, amount: number, year: number, month: number, dueMonth = month) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status) VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
        [groupId, userId, type, amount, groupDueDate(year, dueMonth - 1, 15), `${year}-${String(month).padStart(2, '0')}`],
    ))[0].id;
    let receipt = 0;
    const pay = (groupId: string, items: { id: string; amount: number }[], paidAt: string) =>
        charges.processBatchPayment({ charges: items, notes: 'Datos de prueba', paidAt, groupId, bankName: 'Banco de prueba', transactionId: `PRUEBA-${++receipt}` } as Parameters<ChargesService['processBatchPayment']>[0]);

    // --- Grupo 2026 ---
    const g26 = await group('Caja de prueba 2026', 'caja-prueba-2026', 2026);
    for (const p of PEOPLE) {
        const userId = ids[p.key];
        // Agasajo: un solo cargo de enero que vence en abril (como en 2026).
        const agasajo = await charge(g26, userId, 'agasajo', 60, 2026, 1, 4);
        if (p.key !== 'fabian') await pay(g26, [{ id: agasajo, amount: 60 }], '2026-03-10T15:00:00Z');
        for (let m = 1; m <= 11; m++) {
            const fee = await charge(g26, userId, 'fee', 20, 2026, m);
            const admin = await charge(g26, userId, 'adminFee', 0.5, 2026, m);
            if (m <= PAID_UNTIL[p.key]) await pay(g26, [{ id: fee, amount: 20 }, { id: admin, amount: 0.5 }], `2026-${String(m).padStart(2, '0')}-10T15:00:00Z`);
        }
        // Diciembre sin cuota de ahorro (skipDecember), pero con gestión.
        const decAdmin = await charge(g26, userId, 'adminFee', 0.5, 2026, 12);
        if (p.key === 'ana') await pay(g26, [{ id: decAdmin, amount: 0.5 }], '2026-12-05T15:00:00Z');
    }
    // Préstamo de Beto (agosto, 4 cuotas: sep–dic), pagadas hasta noviembre; y uno de Elena (oct, 2 cuotas), sin pagar.
    await loans.createLoan({ groupId: g26, userId: ids.beto, amount: 400, interestRate: 2, termMonths: 4, simulatedDate: '2026-08-20T15:00:00Z' });
    await loans.createLoan({ groupId: g26, userId: ids.elena, amount: 150, interestRate: 2, termMonths: 2, simulatedDate: '2026-10-18T15:00:00Z' });
    const betoInstallments = rowsOf<{ id: string; amount: number; period: string }>(await db.query(
        `SELECT id, amount::float AS amount, period FROM charges WHERE group_id = $1 AND user_id = $2 AND type IN ('loan_capital','loan_interest') AND period <= '2026-11' ORDER BY period, type`,
        [g26, ids.beto],
    ));
    for (const period of [...new Set(betoInstallments.map((c) => c.period))]) {
        await pay(g26, betoInstallments.filter((c) => c.period === period).map(({ id, amount }) => ({ id, amount })), `${period}-12T15:00:00Z`);
    }

    // --- Grupo 2027 (bolsas de capital) con los valores de enero ---
    const g27 = await group('Caja de prueba 2027', 'caja-prueba-2027', 2027);
    for (const p of PEOPLE) {
        await charge(g27, ids[p.key], 'fee', 20, 2027, 1);
        await charge(g27, ids[p.key], 'adminFee', 0.5, 2027, 1);
        await charge(g27, ids[p.key], 'agasajo', 60, 2027, 1, 4);
    }

    // --- Finanzas personales de Ana ---
    await db.query(`INSERT INTO personal_profiles (user_id, opening_balance, opening_balance_date) VALUES ($1, 850, '2026-11-01')`, [ids.ana]);
    const moves: [string, number, string, string][] = [
        ['income', 620, '2026-11-01', 'Sueldo de noviembre'],
        ['expense', 45.3, '2026-11-04', 'Supermercado'],
        ['expense', 18, '2026-11-12', 'Internet'],
        ['expense', 20.5, '2026-11-10', 'Cuota y gestión de la caja'],
        ['income', 620, '2026-12-01', 'Sueldo de diciembre'],
        ['expense', 62.75, '2026-12-03', 'Supermercado'],
        ['expense', 12, '2026-12-08', 'Farmacia'],
        ['expense', 35, '2026-12-14', 'Regalos de Navidad'],
    ];
    for (const [kind, amount, on, description] of moves) {
        await db.query(
            `INSERT INTO personal_transactions (user_id, kind, amount, occurred_on, description, created_by) VALUES ($1, $2, $3, $4, $5, $6)`,
            [ids.ana, kind, amount, on, description, ids.ana],
        );
    }

    console.log(`Listo: 2 grupos, ${PEOPLE.length} socios (cédulas 1700000001..6), finanzas personales de Ana.`);
    await db.onModuleDestroy?.();
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
