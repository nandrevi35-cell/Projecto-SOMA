import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { PGlite } from '@electric-sql/pglite';
import { MigrationBuilder } from 'node-pg-migrate';
import { up as authHardening } from '../../migrations/1789190000000_auth-hardening';
import { up as deviceLinksMigration } from '../../migrations/1789310000000_device-links';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { DeviceLinkService } from './device-link.service';
import type { MessageQueueService } from '../humanization/message-queue.service';
import type { DatabaseService } from '../database.service';

// Vincular la app con la cuenta (docs/vincular-cuenta.md) contra PostgreSQL real (PGlite) con
// la migración aplicada: código por WhatsApp, huella o PIN, varias cuentas en un celular y
// desvincular al restablecer la contraseña.
describe('Vincular la app (PostgreSQL)', () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'clave-de-prueba-larga-para-jwt';
    let pg: PGlite;
    let db: DatabaseService;
    let auth: AuthService;
    let links: DeviceLinkService;
    const sent: Array<{ phone: string; text: string }> = [];
    const messages = { enqueue: jest.fn((phone: string, text: string) => { sent.push({ phone, text }); return Promise.resolve(true); }) } as unknown as MessageQueueService;
    const device = randomUUID();
    const password = 'clave-segura-9';
    let ana: { id: string; cedula: string };
    let luis: { id: string; cedula: string };

    const user = async (first: string) => {
        const cedula = String(Math.floor(1e9 + Math.random() * 9e9));
        const id = randomUUID();
        await pg.query(
            `INSERT INTO users (id, first_name, second_name, cedula, password, is_active, whatsapp_verified, telefono, password_set_at)
             VALUES ($1, $2, 'Prueba', $3, $4, true, true, $5, NOW())`,
            [id, first, cedula, await bcrypt.hash(password, 4), `09${String(Math.floor(1e7 + Math.random() * 9e7))}`],
        );
        return { id, cedula };
    };
    const ref = (link: { id: string; secret: string }) => ({ linkId: link.id, secret: link.secret });
    const lastCode = () => /\*(\d{6})\*/.exec(sent[sent.length - 1].text)![1];
    // La espera de 60 s entre códigos se salta moviendo el desafío anterior al pasado.
    const ageChallenges = (subject: string) => pg.query(
        `UPDATE auth_link_challenges SET created_at = created_at - interval '2 minutes' WHERE subject = $1`, [subject]);

    beforeAll(async () => {
        pg = new PGlite();
        await pg.exec(`
            CREATE TABLE users (
                id TEXT PRIMARY KEY, cedula TEXT UNIQUE, telefono TEXT, first_name TEXT, second_name TEXT,
                password TEXT, password_set_at TIMESTAMPTZ, is_soma BOOLEAN DEFAULT false, account_owner_id TEXT,
                whatsapp_verified BOOLEAN DEFAULT false, is_active BOOLEAN DEFAULT false, updated_at TIMESTAMPTZ,
                recovery_token TEXT, recovery_expires_at TIMESTAMPTZ
            );
            CREATE TABLE auth_active_sessions (
                subject TEXT PRIMARY KEY, session_id TEXT, expires_at TIMESTAMPTZ, updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        `);
        let sql = '';
        const builder = { sql: (value: string) => { sql += value; } } as MigrationBuilder;
        await authHardening(builder);
        await deviceLinksMigration(builder);
        await pg.exec(sql);
        // PGlite es una sola conexión: el «cliente» de una transacción es la misma base.
        db = { query: (text: string, params?: unknown[]) => pg.query(text, params), getClient: () => Promise.resolve({ query: (text: string, params?: unknown[]) => pg.query(text, params), release: () => undefined }) } as unknown as DatabaseService;
        const sessions = new SessionService(db, new JwtService({ secret: process.env.JWT_SECRET, signOptions: { expiresIn: '12h' } }));
        auth = new AuthService(db, {} as never, {} as never, {} as never, messages, sessions);
        links = new DeviceLinkService(db, auth, sessions, messages);
        ana = await user('Ana');
        luis = await user('Luis');
    }, 30000);
    afterAll(async () => { await pg.close(); });

    it('pide la contraseña correcta, manda el código por WhatsApp y vincula con él', async () => {
        await expect(links.start({ identifier: ana.cedula, password: 'otra', deviceId: device })).rejects.toThrow(/incorrecta/);
        const started = await links.start({ identifier: ana.cedula, password, deviceId: device, deviceName: 'Redmi' });
        expect(started.phoneHint).toHaveLength(2);
        expect(sent).toHaveLength(1);
        await expect(links.start({ identifier: ana.cedula, password, deviceId: device })).rejects.toMatchObject({ status: 429 });

        await expect(links.verify({ challengeId: started.challengeId, code: '000000', deviceId: device }))
            .rejects.toMatchObject({ response: { code: 'LINK_CODE_INVALID', attemptsLeft: 4 } });
        await expect(links.verify({ challengeId: started.challengeId, code: lastCode(), deviceId: randomUUID() }))
            .rejects.toMatchObject({ response: { code: 'LINK_CODE_EXPIRED' } });
        const linked = await links.verify({ challengeId: started.challengeId, code: lastCode(), deviceId: device });
        expect(linked.role).toBe('user');
        expect(linked.token).toBeTruthy();
        expect(linked.link.secret.length).toBeGreaterThanOrEqual(32);
        // El código ya se usó.
        await expect(links.verify({ challengeId: started.challengeId, code: lastCode(), deviceId: device }))
            .rejects.toMatchObject({ response: { code: 'LINK_CODE_EXPIRED' } });
        // Sin huella ni PIN, se entra con la contraseña.
        await expect(links.deviceLogin({ linkId: linked.link.id, secret: linked.link.secret }))
            .rejects.toMatchObject({ response: { code: 'UNLOCK_NOT_SET' } });

        // PIN: débil no; luego entra solo con el PIN correcto.
        await expect(links.setUnlock(ana.id, { linkId: linked.link.id, secret: linked.link.secret, method: 'pin', pin: '123456' }))
            .rejects.toMatchObject({ response: { code: 'PIN_WEAK' } });
        await expect(links.setUnlock(luis.id, { linkId: linked.link.id, secret: linked.link.secret, method: 'pin', pin: '482915' }))
            .rejects.toMatchObject({ status: 403 });
        await links.setUnlock(ana.id, { linkId: linked.link.id, secret: linked.link.secret, method: 'pin', pin: '482915' });
        const entered = await links.deviceLogin({ linkId: linked.link.id, secret: linked.link.secret, pin: '482915' });
        expect(entered).toMatchObject({ role: 'user', user: { id: ana.id } });
        expect((entered.user as Record<string, unknown>).password).toBeUndefined();
        await expect(links.deviceLogin({ linkId: linked.link.id, secret: 'z'.repeat(43), pin: '482915' }))
            .rejects.toMatchObject({ response: { code: 'LINK_REVOKED' } });

        // Cinco PIN fallidos desvinculan.
        for (let i = 4; i >= 1; i--) {
            await expect(links.deviceLogin({ linkId: linked.link.id, secret: linked.link.secret, pin: '000001' }))
                .rejects.toMatchObject({ response: { code: 'PIN_INVALID', attemptsLeft: i } });
        }
        await expect(links.deviceLogin({ linkId: linked.link.id, secret: linked.link.secret, pin: '000001' }))
            .rejects.toMatchObject({ response: { code: 'LINK_REVOKED' } });
        await expect(links.deviceLogin({ linkId: linked.link.id, secret: linked.link.secret, pin: '482915' }))
            .rejects.toMatchObject({ response: { code: 'LINK_REVOKED' } });
    });

    it('un celular con dos cuentas; restablecer la contraseña desvincula solo esa', async () => {
        await ageChallenges(ana.id);
        const a = await links.start({ identifier: ana.cedula, password, deviceId: device });
        const anaLink = (await links.verify({ challengeId: a.challengeId, code: lastCode(), deviceId: device })).link;
        const l = await links.start({ identifier: luis.cedula, password, deviceId: device });
        const luisLink = (await links.verify({ challengeId: l.challengeId, code: lastCode(), deviceId: device })).link;
        await links.setUnlock(ana.id, { ...ref(anaLink), method: 'biometric' });
        await links.setUnlock(luis.id, { ...ref(luisLink), method: 'biometric' });
        expect((await links.deviceLogin(ref(anaLink))).user).toMatchObject({ id: ana.id });
        expect((await links.deviceLogin(ref(luisLink))).user).toMatchObject({ id: luis.id });

        await auth.resetPasswordToCedula(ana.id);
        await expect(links.deviceLogin(ref(anaLink))).rejects.toMatchObject({ response: { code: 'LINK_REVOKED' } });
        expect((await links.deviceLogin(ref(luisLink))).user).toMatchObject({ id: luis.id });

        // Desvincular desde el celular.
        await links.revoke(ref(luisLink));
        await expect(links.deviceLogin(ref(luisLink))).rejects.toMatchObject({ response: { code: 'LINK_REVOKED' } });
    });

    it('la pausa por contraseñas fallidas no bloquea la huella del dueño', async () => {
        await ageChallenges(luis.id);
        const l = await links.start({ identifier: luis.cedula, password, deviceId: device });
        const link = (await links.verify({ challengeId: l.challengeId, code: lastCode(), deviceId: device })).link;
        await links.setUnlock(luis.id, { ...ref(link), method: 'biometric' });
        for (let i = 0; i < 5; i++) {
            await expect(auth.login({ identifier: luis.cedula, password: 'mal' })).rejects.toThrow();
        }
        await expect(auth.login({ identifier: luis.cedula, password })).rejects.toThrow(/incorrecta/);
        expect((await links.deviceLogin(ref(link))).user).toMatchObject({ id: luis.id });
    });
});
