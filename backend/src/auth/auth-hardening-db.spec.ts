import { PGlite } from '@electric-sql/pglite';
import { MigrationBuilder } from 'node-pg-migrate';
import { up } from '../../migrations/1789190000000_auth-hardening';
import { clearLoginFailures, isLoginLocked, recordLoginFailure } from './auth-limits';

/** Las consultas nuevas del acceso contra PostgreSQL real (PGlite) con la migración aplicada. */
describe('endurecimiento del acceso (PostgreSQL)', () => {
    let db: PGlite;

    beforeAll(async () => {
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
    }, 30000);
    afterAll(async () => { await db.close(); });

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
