import { PGlite } from '@electric-sql/pglite';
import * as bcrypt from 'bcrypt';
import { createHmac } from 'crypto';
import { MigrationBuilder } from 'node-pg-migrate';
import { up } from '../../migrations/1789200000000_admin-2fa-receipt-cap';
import { AuthService } from './auth.service';
import {
    ADMIN_CODE_MAX_ATTEMPTS, INVALID_CODE_MESSAGE, adminSecondFactorPhone, createAdminChallenge, verifyAdminChallenge,
} from './admin-second-factor';
import { exceedsAutoAmountCap } from '../receipts/auto-apply.service';

jest.mock('bcrypt', () => ({ compare: jest.fn(), genSalt: jest.fn(), hash: jest.fn() }));

describe('segundo factor del administrador (PostgreSQL)', () => {
    let db: PGlite;
    const OLD_ENV = { ...process.env };

    beforeAll(async () => {
        process.env.JWT_SECRET = 'secreto-de-prueba-del-segundo-factor';
        db = new PGlite();
        await db.exec('CREATE TABLE auto_payment_config (group_id TEXT PRIMARY KEY, enabled BOOLEAN, daily_cap INT);');
        let sql = '';
        await up({ sql: (value: string) => { sql += value; } } as MigrationBuilder);
        await db.exec(sql);
    }, 30000);
    afterAll(async () => { await db.close(); process.env = OLD_ENV; });

    const codeFor = async (challengeId: string) => {
        // El código no se guarda: se prueba por fuerza bruta contra el HMAC (solo en el test).
        const row = await db.query<{ code_hash: string }>('SELECT code_hash FROM auth_login_challenges WHERE id = $1', [challengeId]);
        for (let n = 100000; n < 1000000; n++) {
            const hash = createHmac('sha256', process.env.JWT_SECRET!).update(`admin-login:${challengeId}:${n}`).digest('hex');
            if (hash === row.rows[0].code_hash) return String(n);
        }
        throw new Error('sin código');
    };

    it('el código correcto entra una sola vez', async () => {
        const challenge = (await createAdminChallenge(db))!;
        expect(challenge.code).toMatch(/^\d{6}$/);
        await expect(verifyAdminChallenge(db, challenge.challengeId, challenge.code)).resolves.toBeUndefined();
        await expect(verifyAdminChallenge(db, challenge.challengeId, challenge.code)).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('guarda solo el HMAC del código, no los dígitos', async () => {
        const challenge = (await createAdminChallenge(db))!;
        const row = await db.query<{ code_hash: string }>('SELECT code_hash FROM auth_login_challenges WHERE id = $1', [challenge.challengeId]);
        expect(row.rows[0].code_hash).toMatch(/^[0-9a-f]{64}$/);
        expect(row.rows[0].code_hash).not.toContain(challenge.code);
        expect(await codeFor(challenge.challengeId)).toBe(challenge.code);
    });

    it('tras 5 códigos malos el desafío se borra, aunque luego llegue el bueno', async () => {
        const challenge = (await createAdminChallenge(db))!;
        const wrong = challenge.code === '111111' ? '222222' : '111111';
        for (let i = 0; i < ADMIN_CODE_MAX_ATTEMPTS; i++) {
            await expect(verifyAdminChallenge(db, challenge.challengeId, wrong)).rejects.toThrow(INVALID_CODE_MESSAGE);
        }
        await expect(verifyAdminChallenge(db, challenge.challengeId, challenge.code)).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('un código vencido no sirve', async () => {
        const challenge = (await createAdminChallenge(db))!;
        await db.query(`UPDATE auth_login_challenges SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [challenge.challengeId]);
        await expect(verifyAdminChallenge(db, challenge.challengeId, challenge.code)).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('un ingreso nuevo invalida el desafío anterior', async () => {
        const first = (await createAdminChallenge(db))!;
        await createAdminChallenge(db);
        await expect(verifyAdminChallenge(db, first.challengeId, first.code)).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('rechaza formatos raros sin tocar la base', async () => {
        await expect(verifyAdminChallenge(db, 'no-es-uuid', '123456')).rejects.toThrow(INVALID_CODE_MESSAGE);
        await expect(verifyAdminChallenge(db, '00000000-0000-0000-0000-000000000000', '12345')).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('la migración agrega el tope por comprobante con valores positivos', async () => {
        await db.query(`INSERT INTO auto_payment_config (group_id, enabled, daily_cap) VALUES ('g', true, 30)`);
        await db.query(`UPDATE auto_payment_config SET max_amount = 150.50 WHERE group_id = 'g'`);
        await expect(db.query(`UPDATE auto_payment_config SET max_amount = 0 WHERE group_id = 'g'`)).rejects.toThrow();
    });
});

describe('login del administrador con segundo factor', () => {
    const OLD_ENV = { ...process.env };
    afterEach(() => { process.env = { ...OLD_ENV }; });

    const make = (rows: (sql: string) => Record<string, unknown>[] = () => []) => {
        const db = { query: jest.fn((sql: string) => Promise.resolve({ rows: rows(sql), rowCount: rows(sql).length })) };
        const sessions = { issue: jest.fn().mockResolvedValue('token') };
        const enqueue = jest.fn().mockResolvedValue(true);
        const service = new AuthService(db as never, {} as never, { now: () => new Date() } as never, {} as never, { enqueue } as never, sessions as never);
        return { service, sessions, enqueue };
    };

    it('con teléfono de administración pide el código y no emite sesión', async () => {
        process.env.ADMIN_USERNAME = 'jefa';
        process.env.ADMIN_PASSWORD_HASH = 'hash';
        process.env.ADMIN_WHATSAPP_PHONE = '593991234567';
        process.env.JWT_SECRET = 'secreto-de-prueba';
        (bcrypt.compare as jest.Mock).mockResolvedValue(true);
        const { service, sessions, enqueue } = make((sql) => (sql.includes('RETURNING id') ? [{ id: '11111111-1111-4111-8111-111111111111' }] : []));
        const result = await service.login({ identifier: 'jefa', password: 'buena' });
        expect(result).toMatchObject({ success: false, secondFactor: true, challengeId: '11111111-1111-4111-8111-111111111111', phoneHint: '67' });
        expect(sessions.issue).not.toHaveBeenCalled();
        const [phone, text, extra] = enqueue.mock.calls[0] as [string, string, { sourceKey: string }];
        expect(phone).toBe('593991234567');
        expect(text).toMatch(/\*\d{6}\*/);
        expect(extra.sourceKey).toBe('admin-login:11111111-1111-4111-8111-111111111111');
    });

    it('ADMIN_2FA=off (salida de emergencia) entra solo con la contraseña', async () => {
        process.env.ADMIN_USERNAME = 'jefa';
        process.env.ADMIN_PASSWORD_HASH = 'hash';
        process.env.ADMIN_WHATSAPP_PHONE = '593991234567';
        process.env.ADMIN_2FA = 'off';
        (bcrypt.compare as jest.Mock).mockResolvedValue(true);
        const { service, enqueue } = make();
        await expect(service.login({ identifier: 'jefa', password: 'buena' })).resolves.toMatchObject({ success: true, role: 'admin' });
        expect(enqueue).not.toHaveBeenCalled();
    });

    it('sin la tabla (migración sin aplicar) entra solo con la contraseña', async () => {
        process.env.ADMIN_USERNAME = 'jefa';
        process.env.ADMIN_PASSWORD_HASH = 'hash';
        process.env.ADMIN_WHATSAPP_PHONE = '593991234567';
        (bcrypt.compare as jest.Mock).mockResolvedValue(true);
        const db = {
            query: jest.fn((sql: string) => sql.includes('auth_login_challenges')
                ? Promise.reject(Object.assign(new Error('no existe'), { code: '42P01' }))
                : Promise.resolve({ rows: [], rowCount: 0 })),
        };
        const service = new AuthService(db as never, {} as never, {} as never, {} as never, { enqueue: jest.fn() } as never, { issue: jest.fn().mockResolvedValue('t') } as never);
        await expect(service.login({ identifier: 'jefa', password: 'buena' })).resolves.toMatchObject({ success: true });
    });

    it('adminSecondFactorPhone', () => {
        expect(adminSecondFactorPhone({})).toBeNull();
        expect(adminSecondFactorPhone({ ADMIN_WHATSAPP_PHONE: '5939' })).toBe('5939');
        expect(adminSecondFactorPhone({ ADMIN_WHATSAPP_PHONE: '5939', ADMIN_2FA: 'OFF' })).toBeNull();
    });
});

describe('tope por comprobante del registro automático', () => {
    it('solo frena montos por encima del tope configurado', () => {
        expect(exceedsAutoAmountCap({ max_amount: null }, 5000)).toBe(false);
        expect(exceedsAutoAmountCap(undefined, 5000)).toBe(false);
        expect(exceedsAutoAmountCap({}, 5000)).toBe(false);
        expect(exceedsAutoAmountCap({ max_amount: '150.00' }, 150)).toBe(false);
        expect(exceedsAutoAmountCap({ max_amount: '150.00' }, 150.01)).toBe(true);
        expect(exceedsAutoAmountCap({ max_amount: 100 }, 99.99)).toBe(false);
    });
});
