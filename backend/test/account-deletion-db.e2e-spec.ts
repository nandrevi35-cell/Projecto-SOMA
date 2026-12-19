import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { rowsOf } from '../src/capital/group-cash';
import { AccountDeletionService } from '../src/profile/account-deletion.service';

// «Eliminar mi cuenta» (docs/eliminar-cuenta.md): sin dinero la fila se borra; con dinero la
// cuenta se cierra sin tocar el libro del grupo; un ciclo abierto lo impide por ahora.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Eliminar mi cuenta (Postgres real)', () => {
    const db = new DatabaseService();
    const service = new AccountDeletionService(db);

    const newUser = async (name: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono, password_set_at, whatsapp_verified, fecha_nacimiento, nickname)
         VALUES ($1, 'Prueba', $2, $3, 'x', true, '0991112233', NOW(), true, '1990-01-01', 'Apodo') RETURNING id`,
        [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`],
    ))[0].id;
    const newGroup = async (year: number) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO savings_groups (name, cycle_year) VALUES ($1, $2) RETURNING id`, [`Borrar ${randomUUID().slice(0, 6)}`, year],
    ))[0].id;
    const pendingFor = async (userId: string) => (await service.list()).find((r) => r.userId === userId);

    beforeAll(async () => { await db.onModuleInit(); });
    afterAll(async () => { await db.getPool().end(); });

    it('sin historial de dinero la cuenta se borra entera', async () => {
        const userId = await newUser('Sinpagos');
        const group = await newGroup(2025);
        await db.query(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [group, userId]);
        await db.query(`INSERT INTO personal_profiles (user_id) VALUES ($1)`, [userId]);
        await service.request(userId, '  Ya no participo ');
        await expect(service.request(userId, null)).rejects.toThrow(/Ya pediste/);
        const request = await pendingFor(userId);
        expect(request?.plan).toEqual({ outcome: 'deleted', blockers: [] });
        await expect(service.complete(request!.id, 'admin:prueba')).resolves.toEqual({ success: true, outcome: 'deleted' });
        expect((await db.query('SELECT 1 FROM users WHERE id = $1', [userId])).rowCount).toBe(0);
        const row = rowsOf<{ display_name: string; cedula_hint: string | null; status: string }>(
            await db.query('SELECT display_name, cedula_hint, status FROM account_deletion_requests WHERE id = $1', [request!.id]),
        )[0];
        expect(row).toEqual({ display_name: 'Cuenta eliminada', cedula_hint: null, status: 'completed' });
    });

    it('con pagos se cierra: sin datos personales, sin entrar, el libro intacto', async () => {
        const userId = await newUser('Conpagos');
        const group = await newGroup(2025);
        await db.query(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [group, userId]);
        // Un préstamo es historial de dinero; sin cuotas, para no dejar un cargo pagado sin comprobante
        // que rompa la revisión de integridad que corren las demás pruebas sobre la misma base.
        const loan = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO loans (group_id, user_id, amount, rules_config, created_at) VALUES ($1, $2, 30, '{}', '2025-02-20 15:00:00') RETURNING id`,
            [group, userId],
        ))[0].id;
        await db.query(`INSERT INTO auth_active_sessions (session_id, subject, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`, [randomUUID(), userId]);
        await service.request(userId, null);
        const request = await pendingFor(userId);
        expect(request?.plan?.outcome).toBe('closed');
        await service.complete(request!.id, 'admin:prueba');
        const user = rowsOf<Record<string, unknown>>(await db.query(
            'SELECT closed_at, telefono, nickname, fecha_nacimiento, whatsapp_verified, first_name FROM users WHERE id = $1', [userId],
        ))[0];
        expect(user.closed_at).not.toBeNull();
        expect(user).toMatchObject({ telefono: null, nickname: null, fecha_nacimiento: null, whatsapp_verified: false, first_name: 'Conpagos' });
        expect((await db.query('SELECT 1 FROM loans WHERE id = $1 AND user_id = $2', [loan, userId])).rowCount).toBe(1);
        expect((await db.query('SELECT 1 FROM auth_active_sessions WHERE subject = $1', [userId])).rowCount).toBe(0);
        await expect(service.request(userId, null)).rejects.toThrow(/no se puede/);
    });

    it('un ciclo abierto lo impide; el socio puede cancelar', async () => {
        const userId = await newUser('Abierto');
        const year = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric' }).format(new Date())) + 1;
        const group = await newGroup(year);
        await db.query(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [group, userId]);
        await service.request(userId, null);
        const request = await pendingFor(userId);
        expect(request?.plan?.blockers[0]).toMatch(/Todavía es socio de/);
        await expect(service.complete(request!.id, 'admin:prueba')).rejects.toThrow(/Todavía es socio/);
        expect((await db.query('SELECT 1 FROM users WHERE id = $1 AND closed_at IS NULL', [userId])).rowCount).toBe(1);
        await service.cancel(userId, request!.id);
        expect(await pendingFor(userId)).toBeUndefined();
    });
});
