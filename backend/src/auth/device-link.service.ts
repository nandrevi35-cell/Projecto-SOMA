import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomBytes, randomInt, randomUUID } from 'crypto';
import { DatabaseService } from '../database.service';
import { MessageQueueService } from '../humanization/message-queue.service';
import { buildAccessMessage } from '../messaging/message-catalog';
import { AuthService, withoutSecrets } from './auth.service';
import { SessionService } from './session.service';
import { clearLoginFailures } from './auth-limits';
import {
    LINK_CODE_ATTEMPTS, LINK_CODE_MINUTES, LINK_MAX_PER_DAY, LINK_MAX_PER_SUBJECT_PER_DAY, LINK_RESEND_SECONDS,
    PIN_MAX_FAILURES, attemptsLeft, cleanDeviceName, deviceSecretMatches, hashDeviceSecret, hashLinkCode,
    linkCodeMatches, phoneHint, pinProblem,
} from './device-link';

type Row = Record<string, unknown>;
type UnlockMethod = 'password' | 'biometric' | 'pin';

interface ChallengeRow {
    id: string;
    subject: string;
    device_id: string;
    device_name: string | null;
    code_hash: string;
    attempts: number;
    expired: boolean;
    consumed_at: Date | null;
}

interface LinkRow {
    id: string;
    subject: string;
    secret_hash: string;
    unlock_method: UnlockMethod;
    pin_hash: string | null;
    pin_failures: number;
    revoked_at: Date | null;
}

const LINK_GONE = {
    code: 'LINK_REVOKED',
    message: 'Esta cuenta ya no está vinculada a este celular. Vuelve a vincularla.',
};

/**
 * Vincular la app con la cuenta, como la app de un banco (docs/vincular-cuenta.md,
 * decisión del usuario 2026-12-16):
 *
 * 1. `start`: cédula + contraseña con las MISMAS reglas del ingreso → código de 6 dígitos por
 *    WhatsApp al número de la cuenta (el del admin: ADMIN_WHATSAPP_PHONE, en privado).
 * 2. `verify`: el código → el celular queda vinculado. Recibe un secreto aleatorio (aquí solo
 *    su hash) y una sesión normal.
 * 3. `setUnlock`: con la sesión abierta, el socio elige huella o PIN (o nada).
 * 4. `deviceLogin`: entrar con el secreto (la huella lo libera en el celular) o secreto + PIN
 *    (el PIN se compara aquí, nunca en el celular). Cinco PIN fallidos desvinculan.
 *
 * Un celular puede tener varias cuentas vinculadas; cada una es una fila. La web no cambia.
 */
@Injectable()
export class DeviceLinkService {
    constructor(
        private readonly db: DatabaseService,
        private readonly auth: AuthService,
        private readonly sessions: SessionService,
        private readonly messages: MessageQueueService,
    ) {}

    async start(input: { identifier: string; password: string; deviceId: string; deviceName?: string }) {
        const checked = await this.auth.verifyCredentials(input.identifier, input.password);
        const phone = checked.role === 'admin'
            ? (process.env.ADMIN_WHATSAPP_PHONE || '').trim()
            : (typeof checked.user.telefono === 'string' ? checked.user.telefono : '').trim();
        if (!phone) {
            throw new BadRequestException('Tu cuenta no tiene un WhatsApp registrado. Pide a la administración que lo agregue.');
        }
        const subject = checked.subject;

        const limits = (await this.db.query(
            `SELECT
                (SELECT EXTRACT(EPOCH FROM (NOW() - MAX(created_at)))::int FROM auth_link_challenges WHERE subject = $1) AS since_last,
                (SELECT COUNT(*)::int FROM auth_link_challenges WHERE subject = $1
                    AND (created_at AT TIME ZONE 'America/Guayaquil')::date = (NOW() AT TIME ZONE 'America/Guayaquil')::date) AS today,
                (SELECT COUNT(*)::int FROM auth_link_challenges
                    WHERE (created_at AT TIME ZONE 'America/Guayaquil')::date = (NOW() AT TIME ZONE 'America/Guayaquil')::date) AS all_today`,
            [subject],
        )).rows[0] as { since_last: number | null; today: number; all_today: number };
        if (limits.since_last !== null && limits.since_last < LINK_RESEND_SECONDS) {
            throw new HttpException({
                message: `Espera ${LINK_RESEND_SECONDS - limits.since_last} segundos para pedir otro código.`,
                code: 'LINK_WAIT',
                retryAfter: LINK_RESEND_SECONDS - limits.since_last,
            }, HttpStatus.TOO_MANY_REQUESTS);
        }
        if (limits.today >= LINK_MAX_PER_SUBJECT_PER_DAY || limits.all_today >= LINK_MAX_PER_DAY) {
            throw new HttpException('Pediste demasiados códigos hoy. Inténtalo de nuevo mañana.', HttpStatus.TOO_MANY_REQUESTS);
        }

        const id = randomUUID();
        const code = randomInt(100000, 1000000).toString();
        // Un código nuevo invalida los anteriores de la cuenta: solo sirve el último que llegó.
        await this.db.query(
            `UPDATE auth_link_challenges SET expires_at = NOW()
             WHERE subject = $1 AND consumed_at IS NULL AND expires_at > NOW()`,
            [subject],
        );
        const inserted = (await this.db.query(
            `INSERT INTO auth_link_challenges (id, subject, device_id, device_name, code_hash, expires_at)
             VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(mins => $6::int))
             RETURNING expires_at`,
            [id, subject, input.deviceId, cleanDeviceName(input.deviceName), hashLinkCode(id, code), LINK_CODE_MINUTES],
        )).rows[0] as { expires_at: Date };

        const firstName = checked.role === 'admin' ? '' : (typeof checked.user.first_name === 'string' ? checked.user.first_name : '');
        await this.messages.enqueue(phone, buildAccessMessage('device_link', { firstName, otp: code }));

        return {
            challengeId: id,
            phoneHint: phoneHint(phone),
            expiresAt: new Date(inserted.expires_at).toISOString(),
            resendAfter: LINK_RESEND_SECONDS,
        };
    }

    async verify(input: { challengeId: string; code: string; deviceId: string; deviceName?: string }) {
        const client = await this.db.getClient();
        let subject: string;
        let linkId: string;
        const secret = randomBytes(32).toString('base64url');
        try {
            await client.query('BEGIN');
            const challenge = (await client.query(
                `SELECT id, subject, device_id, device_name, code_hash, attempts, consumed_at,
                        expires_at <= NOW() AS expired
                 FROM auth_link_challenges WHERE id = $1 FOR UPDATE`,
                [input.challengeId],
            )).rows[0] as ChallengeRow | undefined;
            if (!challenge || challenge.device_id !== input.deviceId || challenge.consumed_at || challenge.expired || challenge.attempts >= LINK_CODE_ATTEMPTS) {
                throw new BadRequestException({ code: 'LINK_CODE_EXPIRED', message: 'Este código ya no sirve. Pide uno nuevo.' });
            }
            if (!linkCodeMatches(challenge.id, challenge.code_hash, input.code)) {
                const attempts = challenge.attempts + 1;
                await client.query('UPDATE auth_link_challenges SET attempts = $2 WHERE id = $1', [challenge.id, attempts]);
                await client.query('COMMIT');
                const left = attemptsLeft(attempts);
                throw new BadRequestException(left > 0
                    ? { code: 'LINK_CODE_INVALID', message: `Código incorrecto. Te ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`}.`, attemptsLeft: left }
                    : { code: 'LINK_CODE_EXPIRED', message: 'Fallaste el código 5 veces. Pide uno nuevo.' });
            }
            // La cuenta pudo cambiar en estos minutos (suspendida, contraseña restablecida).
            await this.auth.assertCanSignIn(challenge.subject);
            subject = challenge.subject;
            await client.query('UPDATE auth_link_challenges SET consumed_at = NOW() WHERE id = $1', [challenge.id]);
            // Volver a vincular el mismo celular reemplaza el vínculo anterior (y su huella o PIN).
            await client.query(
                `UPDATE auth_device_links SET revoked_at = NOW(), revoked_reason = 'vinculado de nuevo'
                 WHERE subject = $1 AND device_id = $2 AND revoked_at IS NULL`,
                [subject, challenge.device_id],
            );
            linkId = ((await client.query(
                `INSERT INTO auth_device_links (subject, device_id, device_name, secret_hash, last_used_at)
                 VALUES ($1, $2, $3, $4, NOW()) RETURNING id`,
                [subject, challenge.device_id, cleanDeviceName(input.deviceName) ?? challenge.device_name, hashDeviceSecret(secret)],
            )).rows[0] as { id: string }).id;
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
        } finally {
            client.release();
        }
        // Quien demostró tener su WhatsApp ya no espera la pausa por intentos fallidos.
        await clearLoginFailures(this.db, subject);
        return { ...(await this.openSession(subject)), link: { id: linkId, secret, method: 'password' as UnlockMethod } };
    }

    async setUnlock(sessionSubject: string, input: { linkId: string; secret: string; method: UnlockMethod; pin?: string }) {
        const link = await this.activeLink(input.linkId, input.secret);
        if (link.subject !== sessionSubject) throw new ForbiddenException(LINK_GONE);
        let pinHash: string | null = null;
        if (input.method === 'pin') {
            const problem = pinProblem(input.pin);
            if (problem) throw new BadRequestException({ code: 'PIN_WEAK', message: problem });
            pinHash = await bcrypt.hash(String(input.pin), 10);
        }
        await this.db.query(
            `UPDATE auth_device_links SET unlock_method = $2, pin_hash = $3, pin_failures = 0 WHERE id = $1`,
            [link.id, input.method, pinHash],
        );
        return { success: true, method: input.method };
    }

    async deviceLogin(input: { linkId: string; secret: string; pin?: string }) {
        const client = await this.db.getClient();
        let subject: string;
        try {
            await client.query('BEGIN');
            const link = (await client.query(
                `SELECT id, subject, secret_hash, unlock_method, pin_hash, pin_failures, revoked_at
                 FROM auth_device_links WHERE id = $1 FOR UPDATE`,
                [input.linkId],
            )).rows[0] as LinkRow | undefined;
            if (!link || link.revoked_at || !deviceSecretMatches(link.secret_hash, input.secret)) {
                throw new ForbiddenException(LINK_GONE);
            }
            if (link.unlock_method === 'password') {
                throw new BadRequestException({ code: 'UNLOCK_NOT_SET', message: 'Entra con tu contraseña.' });
            }
            if (link.unlock_method === 'pin') {
                const ok = typeof input.pin === 'string' && /^\d{6}$/.test(input.pin) && !!link.pin_hash
                    && await bcrypt.compare(input.pin, link.pin_hash);
                if (!ok) {
                    const failures = link.pin_failures + 1;
                    if (failures >= PIN_MAX_FAILURES) {
                        await client.query(
                            `UPDATE auth_device_links SET pin_failures = $2, revoked_at = NOW(), revoked_reason = 'PIN fallido 5 veces' WHERE id = $1`,
                            [link.id, failures],
                        );
                        await client.query('COMMIT');
                        throw new ForbiddenException({
                            code: 'LINK_REVOKED',
                            message: 'Fallaste el PIN 5 veces. Por seguridad desvinculamos esta cuenta del celular: vuelve a vincularla.',
                        });
                    }
                    await client.query('UPDATE auth_device_links SET pin_failures = $2 WHERE id = $1', [link.id, failures]);
                    await client.query('COMMIT');
                    const left = PIN_MAX_FAILURES - failures;
                    throw new BadRequestException({
                        code: 'PIN_INVALID',
                        message: `PIN incorrecto. Te ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`}.`,
                        attemptsLeft: left,
                    });
                }
            }
            await client.query('UPDATE auth_device_links SET pin_failures = 0, last_used_at = NOW() WHERE id = $1', [link.id]);
            subject = link.subject;
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
        } finally {
            client.release();
        }
        // La pausa por contraseñas fallidas no frena la huella o el PIN: es otro factor, y quien
        // falla contraseñas en la web no debe dejar al dueño sin entrar desde su celular.
        try {
            await this.auth.assertCanSignIn(subject, { ignoreLock: true });
        } catch {
            await this.db.query(
                `UPDATE auth_device_links SET revoked_at = NOW(), revoked_reason = 'cuenta sin acceso' WHERE id = $1 AND revoked_at IS NULL`,
                [input.linkId],
            );
            throw new ForbiddenException(LINK_GONE);
        }
        return this.openSession(subject, true);
    }

    /** Desvincular desde el celular (con su secreto). Responde igual exista o no el vínculo. */
    async revoke(input: { linkId: string; secret: string }) {
        const link = (await this.db.query(
            'SELECT id, secret_hash FROM auth_device_links WHERE id = $1 AND revoked_at IS NULL',
            [input.linkId],
        )).rows[0] as Pick<LinkRow, 'id' | 'secret_hash'> | undefined;
        if (link && deviceSecretMatches(link.secret_hash, input.secret)) {
            await this.db.query(
                `UPDATE auth_device_links SET revoked_at = NOW(), revoked_reason = 'desvinculado en el celular' WHERE id = $1`,
                [link.id],
            );
        }
        return { success: true };
    }

    private async activeLink(linkId: string, secret: string): Promise<LinkRow> {
        const link = (await this.db.query(
            `SELECT id, subject, secret_hash, unlock_method, pin_hash, pin_failures, revoked_at
             FROM auth_device_links WHERE id = $1`,
            [linkId],
        )).rows[0] as LinkRow | undefined;
        if (!link || link.revoked_at || !deviceSecretMatches(link.secret_hash, secret)) throw new ForbiddenException(LINK_GONE);
        return link;
    }

    /** La misma respuesta que el ingreso con contraseña. */
    private async openSession(subject: string, ignoreLock = false) {
        const account = await this.auth.assertCanSignIn(subject, { ignoreLock });
        if (account.role === 'admin') {
            return { success: true, role: 'admin' as const, token: await this.sessions.issue('admin', 'admin') };
        }
        const token = await this.sessions.issue(account.user.id, 'user');
        return { success: true, role: 'user' as const, token, user: withoutSecrets(account.user as unknown as Row) };
    }
}
