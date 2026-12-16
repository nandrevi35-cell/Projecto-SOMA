import * as bcrypt from 'bcrypt';
import { AuthService, withoutSecrets } from './auth.service';
import {
    INVALID_CREDENTIALS_MESSAGE, assertPasswordNotCedula, clearLoginFailures, ecuadorDay, isLoginLocked,
    recordLoginFailure,
} from './auth-limits';

jest.mock('bcrypt', () => ({
    compare: jest.fn(),
    genSalt: jest.fn().mockResolvedValue('salt'),
    hash: jest.fn().mockResolvedValue('hash-secreto'),
}));

type Handler = (sql: string, params: unknown[]) => { rows?: Record<string, unknown>[]; rowCount?: number } | Error | undefined;

/** Base de datos falsa: cada consulta pasa por `handler`; sin respuesta devuelve 0 filas. */
function fakeDb(handler: Handler) {
    const query = jest.fn((sql: string, params: unknown[] = []) => {
        const out = handler(sql, params);
        if (out instanceof Error) return Promise.reject(out);
        return Promise.resolve({ rows: out?.rows ?? [], rowCount: out?.rowCount ?? out?.rows?.length ?? 0 });
    });
    return { query };
}

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-de-prueba';

const missing = (code: string) => Object.assign(new Error('missing'), { code });

function makeService(db: { query: jest.Mock }, extra: { enqueue?: jest.Mock } = {}) {
    const sessions = { issue: jest.fn().mockResolvedValue('token') };
    const enqueue = extra.enqueue ?? jest.fn();
    const service = new AuthService(
        db as never,
        {} as never,
        { now: () => new Date() } as never,
        { getResponse: () => ({ text: 'código' }) } as never,
        { enqueue } as never,
        sessions as never,
    );
    return { service, sessions, enqueue };
}

const member = {
    id: 'member', cedula: '1712345678', telefono: '0991234567', first_name: 'Ana', second_name: 'Pérez',
    password: 'hash', password_set_at: '2026-01-01', is_active: true, whatsapp_verified: true,
    recovery_token: 'x', recovery_expires_at: null, recovery_requested_at: null,
    recovery_sends_day: null, recovery_sends_count: 0, recovery_failures: 0,
};

describe('login: un solo mensaje y pausa por cuenta', () => {
    const OLD_ENV = { ...process.env };
    beforeEach(() => {
        jest.clearAllMocks();
        process.env.ADMIN_USERNAME = 'jefa';
        process.env.ADMIN_PASSWORD_HASH = 'hash-admin';
    });
    afterAll(() => { process.env = OLD_ENV; });

    it('cédula inexistente, contraseña mala y admin con clave mala responden igual', async () => {
        (bcrypt.compare as jest.Mock).mockResolvedValue(false);
        const db = fakeDb((sql) => (sql.startsWith('SELECT * FROM users') ? { rows: [member] } : undefined));
        const { service } = makeService(db);
        const noUser = makeService(fakeDb(() => undefined)).service;

        const messages = await Promise.all([
            noUser.login({ identifier: '0000000000', password: 'x' }).catch((e: Error) => e.message),
            service.login({ identifier: member.cedula, password: 'mala' }).catch((e: Error) => e.message),
            service.login({ identifier: 'jefa', password: 'mala' }).catch((e: Error) => e.message),
        ]);
        expect(messages).toEqual([INVALID_CREDENTIALS_MESSAGE, INVALID_CREDENTIALS_MESSAGE, INVALID_CREDENTIALS_MESSAGE]);
    });

    it('cuenta en pausa: ni la contraseña correcta entra y no se compara el hash', async () => {
        (bcrypt.compare as jest.Mock).mockResolvedValue(true);
        const db = fakeDb((sql) => {
            if (sql.startsWith('SELECT * FROM users')) return { rows: [member] };
            if (sql.includes('FROM auth_login_failures')) return { rows: [{ locked: true }] };
            return undefined;
        });
        const { service, sessions } = makeService(db);
        await expect(service.login({ identifier: member.cedula, password: 'buena' })).rejects.toThrow(INVALID_CREDENTIALS_MESSAGE);
        expect(bcrypt.compare).not.toHaveBeenCalled();
        expect(sessions.issue).not.toHaveBeenCalled();
    });

    it('un fallo se registra y un ingreso correcto borra los fallos', async () => {
        const db = fakeDb((sql) => (sql.startsWith('SELECT * FROM users') ? { rows: [member] } : undefined));
        const { service } = makeService(db);
        (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);
        await expect(service.login({ identifier: member.cedula, password: 'mala' })).rejects.toThrow();
        expect(db.query.mock.calls.some(([sql]) => String(sql).startsWith('INSERT INTO auth_login_failures'))).toBe(true);

        (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
        const ok = await service.login({ identifier: member.cedula, password: 'buena' });
        expect(db.query).toHaveBeenCalledWith('DELETE FROM auth_login_failures WHERE subject = $1', ['member']);
        // La respuesta nunca trae el hash ni el estado de los códigos.
        expect(JSON.stringify(ok)).not.toMatch(/"password"|recovery_/);
    });

    it('sin la tabla (migración sin aplicar) el login funciona como antes', async () => {
        (bcrypt.compare as jest.Mock).mockResolvedValue(true);
        const db = fakeDb((sql) => {
            if (sql.startsWith('SELECT * FROM users')) return { rows: [member] };
            if (sql.includes('auth_login_failures')) return missing('42P01');
            return undefined;
        });
        await expect(makeService(db).service.login({ identifier: member.cedula, password: 'buena' })).resolves.toMatchObject({ success: true });
    });
});

describe('auth-limits', () => {
    it('al quinto fallo pausa la cuenta', async () => {
        const db = fakeDb((sql) => (sql.startsWith('INSERT INTO auth_login_failures') ? { rows: [{ failures: 5 }] } : undefined));
        await recordLoginFailure(db, 'admin');
        expect(db.query.mock.calls[1][0]).toContain('SET locked_until = NOW() + make_interval');
    });

    it('antes del quinto fallo no pausa', async () => {
        const db = fakeDb(() => ({ rows: [{ failures: 4 }] }));
        await recordLoginFailure(db, 'admin');
        expect(db.query).toHaveBeenCalledTimes(1);
    });

    it('tolera la tabla ausente y propaga otros errores', async () => {
        const absent = fakeDb(() => missing('42P01'));
        await expect(isLoginLocked(absent as never, 'x')).resolves.toBe(false);
        await expect(recordLoginFailure(absent as never, 'x')).resolves.toBeUndefined();
        await expect(clearLoginFailures(absent as never, 'x')).resolves.toBeUndefined();
        const broken = fakeDb(() => new Error('caída'));
        await expect(isLoginLocked(broken as never, 'x')).rejects.toThrow('caída');
    });

    it('la contraseña no puede contener la cédula', () => {
        expect(() => assertPasswordNotCedula('ab1712345678', '1712345678')).toThrow('cédula');
        expect(() => assertPasswordNotCedula('otra-clave-larga', '1712345678')).not.toThrow();
    });

    it('el día es el de Ecuador, no el del servidor (UTC)', () => {
        expect(ecuadorDay(new Date('2026-12-07T03:00:00Z'))).toBe('2026-12-06');
    });
});

describe('desactivar o borrar cierra la sesión', () => {
    it('suspendUser y bulkSuspendUsers borran la sesión activa', async () => {
        const db = fakeDb(() => ({ rows: [{ ...member, is_active: false }] }));
        const { service } = makeService(db);
        const result = await service.suspendUser('member');
        expect(db.query).toHaveBeenCalledWith('DELETE FROM auth_active_sessions WHERE subject = ANY($1::text[])', [['member']]);
        expect(JSON.stringify(result)).not.toMatch(/"password"/);
        await service.bulkSuspendUsers(['a', 'b']);
        expect(db.query).toHaveBeenLastCalledWith('DELETE FROM auth_active_sessions WHERE subject = ANY($1::text[])', [['a', 'b']]);
    });

    it('withoutSecrets quita hash y estado de los códigos', () => {
        expect(withoutSecrets({ id: '1', password: 'h', recovery_token: 't', recovery_failures: 2, first_name: 'Ana' }))
            .toEqual({ id: '1', first_name: 'Ana' });
    });
});
