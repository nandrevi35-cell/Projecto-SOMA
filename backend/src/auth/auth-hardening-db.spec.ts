import { PGlite } from '@electric-sql/pglite';
import { MigrationBuilder } from 'node-pg-migrate';
import { up } from '../../migrations/1789190000000_auth-hardening';
import { AuthService } from './auth.service';
import { clearLoginFailures, ecuadorDay, isLoginLocked, recordLoginFailure } from './auth-limits';

/** Las consultas nuevas del acceso contra PostgreSQL real (PGlite) con la migración aplicada. */
describe('endurecimiento del acceso (PostgreSQL)', () => {
    let db: PGlite;
    let service: AuthService;
    const enqueue = jest.fn();

    beforeAll(async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-de-prueba';
        db = new PGlite();
        await db.exec(`
            CREATE TABLE users (
                id TEXT PRIMARY KEY, cedula TEXT UNIQUE, telefono TEXT, first_name TEXT, second_name TEXT,
                password TEXT, password_set_at TIMESTAMPTZ, is_soma BOOLEAN DEFAULT false,
                recovery_token TEXT, recovery_expires_at TIMESTAMPTZ
            );
            CREATE TABLE auth_active_sessions (subject TEXT PRIMARY KEY);
        `);
        let sql = '';
        await up({ sql: (value: string) => { sql += value; } } as MigrationBuilder);
        await db.exec(sql);
        service = new AuthService(
            db as never,
            {} as never,
            { now: () => new Date() } as never,
            { getResponse: () => ({ text: 'código' }) } as never,
            { enqueue } as never,
            {} as never,
        );
    }, 30000);
    afterAll(async () => { await db.close(); });

    const addUser = (id: string, cedula: string) =>
        db.query(`INSERT INTO users (id, cedula, telefono, first_name, password_set_at) VALUES ($1, $2, '0991234567', 'Ana', NOW())`, [id, cedula]);

    it('un código por minuto y por cédula: el segundo pedido no reemplaza el primero', async () => {
        await addUser('u1', '1712345678');
        await service.recoverRequest('1712345678');
        const first = await db.query<{ recovery_token: string; recovery_sends_count: number; recovery_sends_day: unknown }>(
            'SELECT recovery_token, recovery_sends_count, recovery_sends_day::text AS recovery_sends_day FROM users WHERE id = $1', ['u1']);
        expect(first.rows[0]).toMatchObject({ recovery_sends_count: 1, recovery_sends_day: ecuadorDay() });

        await expect(service.recoverRequest('1712345678')).rejects.toThrow('menos de un minuto');
        const after = await db.query<{ recovery_token: string }>('SELECT recovery_token FROM users WHERE id = $1', ['u1']);
        expect(after.rows[0].recovery_token).toBe(first.rows[0].recovery_token);
        expect(enqueue).toHaveBeenCalledTimes(1);
    });

    it('cinco códigos al día por cédula, contando también los de ayer como un día nuevo', async () => {
        await addUser('u2', '1712345679');
        await db.query(`UPDATE users SET recovery_sends_day = $1::date, recovery_sends_count = 5 WHERE id = 'u2'`, [ecuadorDay()]);
        await expect(service.recoverRequest('1712345679')).rejects.toThrow('5 códigos hoy');

        await db.query(`UPDATE users SET recovery_sends_day = CURRENT_DATE - 2, recovery_sends_count = 5 WHERE id = 'u2'`);
        await service.recoverRequest('1712345679');
        const row = await db.query<{ recovery_sends_count: number }>('SELECT recovery_sends_count FROM users WHERE id = $1', ['u2']);
        expect(row.rows[0].recovery_sends_count).toBe(1);
    });

    it('tope diario de todo SOMA (39 + 1 de u2 = 40)', async () => {
        await addUser('u3', '1712345680');
        await db.query(`UPDATE users SET recovery_sends_day = $1::date, recovery_sends_count = 39 WHERE id = 'u1'`, [ecuadorDay()]);
        await expect(service.recoverRequest('1712345680')).rejects.toThrow('muchos códigos');
    });

    it('los intentos fallidos del código se guardan en la base', async () => {
        await db.query(`UPDATE users SET recovery_failures = 0 WHERE id = 'u1'`);
        await expect(service.recoverVerify({ cedula: '1712345678', otp: '000000', newPassword: 'clave-nueva-1' })).rejects.toThrow('Código inválido');
        const row = await db.query<{ recovery_failures: number }>('SELECT recovery_failures FROM users WHERE id = $1', ['u1']);
        expect(row.rows[0].recovery_failures).toBe(1);
    });

    it('cinco fallos de ingreso pausan la cuenta 15 minutos y un ingreso bueno la libera', async () => {
        for (let i = 0; i < 4; i++) await recordLoginFailure(db, 'admin');
        expect(await isLoginLocked(db, 'admin')).toBe(false);
        await recordLoginFailure(db, 'admin');
        expect(await isLoginLocked(db, 'admin')).toBe(true);
        const row = await db.query<{ failures: number; minutes: number }>(
            `SELECT failures, ROUND(EXTRACT(EPOCH FROM locked_until - NOW()) / 60)::int AS minutes FROM auth_login_failures WHERE subject = 'admin'`);
        expect(row.rows[0]).toEqual({ failures: 0, minutes: 15 });
        await clearLoginFailures(db, 'admin');
        expect(await isLoginLocked(db, 'admin')).toBe(false);
    });

    it('fallos viejos (más de 15 minutos) no se suman', async () => {
        await db.query(`INSERT INTO auth_login_failures (subject, failures, updated_at) VALUES ('viejo', 4, NOW() - INTERVAL '20 minutes')`);
        await recordLoginFailure(db, 'viejo');
        const row = await db.query<{ failures: number }>(`SELECT failures FROM auth_login_failures WHERE subject = 'viejo'`);
        expect(row.rows[0].failures).toBe(1);
        expect(await isLoginLocked(db, 'viejo')).toBe(false);
    });
});
