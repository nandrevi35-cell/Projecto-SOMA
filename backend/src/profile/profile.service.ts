import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomInt, randomUUID } from 'crypto';
import { DatabaseService } from '../database.service';
import { MessageQueueService } from '../humanization/message-queue.service';
import { buildAccessMessage } from '../messaging/message-catalog';
import { fullNameSql, greetingNameSql } from '../common/member-name';
import { phoneHint } from '../auth/device-link';
import { memberDeletionRequest } from './account-deletion.service';
import {
    PHONE_CODE_ATTEMPTS, PHONE_CODE_MINUTES, PHONE_MAX_PER_DAY, PHONE_MAX_PER_USER_PER_DAY, PHONE_RESEND_SECONDS,
    ProfileRuleError, cleanAvatar, cleanEmail, cleanMobile, cleanNickname, cleanNote, cleanRequest,
    hashPhoneCode, phoneCodeMatches, sameMobile, type ProfileField,
} from './profile-rules';

type Row = Record<string, unknown>;

interface ProfileUser {
    id: string;
    first_name: string;
    middle_name: string | null;
    last_name: string;
    second_last_name: string | null;
    full_name: string | null;
    greeting_name: string;
    nickname: string | null;
    avatar: string | null;
    cedula: string;
    email: string | null;
    telefono: string | null;
    fecha_nacimiento: string | null;
    sexo: 'F' | 'M' | null;
    whatsapp_verified: boolean;
    password_set: boolean;
    is_soma: boolean;
    account_owner_id: string | null;
    created_at: Date | null;
}

/** Día de Ecuador (reloj real): las fechas de nacimiento no pueden ser futuras. */
function ecuadorToday(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function rule<T>(fn: () => T): T {
    try {
        return fn();
    } catch (error) {
        if (error instanceof ProfileRuleError) throw new BadRequestException(error.message);
        throw error;
    }
}

/**
 * Perfil del socio (docs/perfil.md). El socio cambia solo apodo, avatar y correo; el WhatsApp
 * con un código al número nuevo; fecha de nacimiento y sexo con aprobación de la
 * administración; nombres y cédula con «Pedir corrección». Siempre el `sub` del JWT.
 */
@Injectable()
export class ProfileService {
    constructor(private readonly db: DatabaseService, private readonly messages: MessageQueueService) {}

    private async loadUser(userId: string): Promise<ProfileUser> {
        const res = await this.db.query(
            `SELECT u.id, u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name,
                    ${fullNameSql('u')} AS full_name, ${greetingNameSql('u')} AS greeting_name,
                    u.nickname, u.avatar, u.cedula, u.email, u.telefono, u.fecha_nacimiento, u.sexo,
                    COALESCE(u.whatsapp_verified, false) AS whatsapp_verified,
                    u.password_set_at IS NOT NULL AS password_set, COALESCE(u.is_soma, false) AS is_soma,
                    u.account_owner_id, u.created_at
             FROM users u WHERE u.id = $1`,
            [userId],
        );
        const user = res.rows[0] as ProfileUser | undefined;
        if (!user) throw new NotFoundException('No encontramos tu cuenta.');
        if (user.is_soma || user.account_owner_id) throw new ForbiddenException('Esta cuenta no tiene perfil propio.');
        return user;
    }

    async get(userId: string) {
        const user = await this.loadUser(userId);
        const [pendingPhone, requests, deletionRequest] = await Promise.all([
            this.db.query(
                `SELECT id, new_phone, expires_at FROM auth_phone_changes
                 WHERE user_id = $1 AND consumed_at IS NULL AND expires_at > NOW() AND attempts < $2
                 ORDER BY created_at DESC LIMIT 1`,
                [userId, PHONE_CODE_ATTEMPTS],
            ),
            this.db.query(
                `SELECT id, field, current_value, requested_value, note, status, resolution_note, resolved_at, created_at
                 FROM profile_change_requests
                 WHERE user_id = $1 AND (status = 'pending' OR resolved_at > NOW() - INTERVAL '30 days')
                 ORDER BY created_at DESC LIMIT 20`,
                [userId],
            ),
            memberDeletionRequest(this.db, userId),
        ]);
        const phone = pendingPhone.rows[0] as { id: string; new_phone: string; expires_at: Date } | undefined;
        return {
            id: user.id,
            names: { first_name: user.first_name, middle_name: user.middle_name, last_name: user.last_name, second_last_name: user.second_last_name },
            fullName: user.full_name,
            greetingName: user.greeting_name,
            nickname: user.nickname,
            avatar: user.avatar,
            cedula: user.cedula,
            email: user.email,
            telefono: user.telefono,
            fechaNacimiento: user.fecha_nacimiento,
            sexo: user.sexo,
            whatsappVerified: user.whatsapp_verified,
            passwordSet: user.password_set,
            memberSince: user.created_at ? new Date(user.created_at).toISOString() : null,
            pendingPhone: phone ? { changeId: phone.id, phone: phone.new_phone, expiresAt: new Date(phone.expires_at).toISOString() } : null,
            deletionRequest,
            requests: (requests.rows as Row[]).map((r) => ({
                id: r.id,
                field: r.field,
                currentValue: r.current_value,
                requestedValue: r.requested_value,
                note: r.note,
                status: r.status,
                resolutionNote: r.resolution_note,
                resolvedAt: r.resolved_at ? new Date(r.resolved_at as Date).toISOString() : null,
                createdAt: new Date(r.created_at as Date).toISOString(),
            })),
        };
    }

    async update(userId: string, body: { nickname?: string | null; avatar?: string | null; email?: string }) {
        await this.loadUser(userId);
        const sets: string[] = [];
        const params: unknown[] = [userId];
        if (body.nickname !== undefined) {
            params.push(rule(() => cleanNickname(body.nickname)));
            sets.push(`nickname = $${params.length}`);
        }
        if (body.avatar !== undefined) {
            params.push(rule(() => cleanAvatar(body.avatar)));
            sets.push(`avatar = $${params.length}`);
        }
        if (body.email !== undefined) {
            const email = rule(() => cleanEmail(body.email));
            const taken = await this.db.query('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2 LIMIT 1', [email, userId]);
            if (taken.rows.length) throw new ConflictException('Ese correo ya lo usa otra cuenta de SOMA.');
            params.push(email);
            sets.push(`email = $${params.length}`);
        }
        if (sets.length) await this.db.query(`UPDATE users SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, params);
        return this.get(userId);
    }

    /** Paso 1: el código va al número NUEVO. El registrado no cambia todavía. */
    async startPhoneChange(userId: string, rawPhone: string) {
        const user = await this.loadUser(userId);
        const phone = rule(() => cleanMobile(rawPhone));
        if (sameMobile(phone, user.telefono)) throw new BadRequestException('Ese ya es tu número registrado.');
        const limits = (await this.db.query(
            `SELECT
                (SELECT EXTRACT(EPOCH FROM (NOW() - MAX(created_at)))::int FROM auth_phone_changes WHERE user_id = $1) AS since_last,
                (SELECT COUNT(*)::int FROM auth_phone_changes WHERE user_id = $1
                    AND (created_at AT TIME ZONE 'America/Guayaquil')::date = (NOW() AT TIME ZONE 'America/Guayaquil')::date) AS today,
                (SELECT COUNT(*)::int FROM auth_phone_changes
                    WHERE (created_at AT TIME ZONE 'America/Guayaquil')::date = (NOW() AT TIME ZONE 'America/Guayaquil')::date) AS all_today`,
            [userId],
        )).rows[0] as { since_last: number | null; today: number; all_today: number };
        if (limits.since_last !== null && limits.since_last < PHONE_RESEND_SECONDS) {
            throw new HttpException({
                message: `Espera ${PHONE_RESEND_SECONDS - limits.since_last} segundos para pedir otro código.`,
                retryAfter: PHONE_RESEND_SECONDS - limits.since_last,
            }, HttpStatus.TOO_MANY_REQUESTS);
        }
        if (limits.today >= PHONE_MAX_PER_USER_PER_DAY || limits.all_today >= PHONE_MAX_PER_DAY) {
            throw new HttpException('Pediste demasiados códigos hoy. Inténtalo de nuevo mañana.', HttpStatus.TOO_MANY_REQUESTS);
        }
        const id = randomUUID();
        const code = randomInt(100000, 1000000).toString();
        await this.db.query(
            'UPDATE auth_phone_changes SET expires_at = NOW() WHERE user_id = $1 AND consumed_at IS NULL AND expires_at > NOW()',
            [userId],
        );
        const inserted = (await this.db.query(
            `INSERT INTO auth_phone_changes (id, user_id, new_phone, code_hash, expires_at)
             VALUES ($1, $2, $3, $4, NOW() + make_interval(mins => $5::int)) RETURNING expires_at`,
            [id, userId, phone, hashPhoneCode(id, phone, code), PHONE_CODE_MINUTES],
        )).rows[0] as { expires_at: Date };
        await this.messages.enqueue(phone, buildAccessMessage('phone_change', { firstName: user.greeting_name, otp: code }));
        return { changeId: id, phone, expiresAt: new Date(inserted.expires_at).toISOString(), resendAfter: PHONE_RESEND_SECONDS };
    }

    /** Paso 2: con el código, el número nuevo reemplaza al anterior y queda verificado. */
    async verifyPhoneChange(userId: string, changeId: string, code: string) {
        const client = await this.db.getClient();
        let oldPhone: string | null = null;
        let newPhone = '';
        let greeting = '';
        try {
            await client.query('BEGIN');
            const change = (await client.query(
                `SELECT c.id, c.new_phone, c.code_hash, c.attempts, c.consumed_at, c.expires_at <= NOW() AS expired,
                        u.telefono AS old_phone, ${greetingNameSql('u')} AS greeting_name
                 FROM auth_phone_changes c JOIN users u ON u.id = c.user_id
                 WHERE c.id = $1 AND c.user_id = $2 FOR UPDATE OF c`,
                [changeId, userId],
            )).rows[0] as { id: string; new_phone: string; code_hash: string; attempts: number; consumed_at: Date | null; expired: boolean; old_phone: string | null; greeting_name: string } | undefined;
            if (!change || change.consumed_at || change.expired || change.attempts >= PHONE_CODE_ATTEMPTS) {
                throw new BadRequestException({ code: 'PHONE_CODE_EXPIRED', message: 'Este código ya no sirve. Pide uno nuevo.' });
            }
            if (!phoneCodeMatches(change.id, change.new_phone, change.code_hash, code)) {
                const attempts = change.attempts + 1;
                await client.query('UPDATE auth_phone_changes SET attempts = $2 WHERE id = $1', [change.id, attempts]);
                await client.query('COMMIT');
                const left = PHONE_CODE_ATTEMPTS - attempts;
                throw new BadRequestException(left > 0
                    ? { code: 'PHONE_CODE_INVALID', message: `Código incorrecto. Te ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`}.`, attemptsLeft: left }
                    : { code: 'PHONE_CODE_EXPIRED', message: 'Fallaste el código 5 veces. Pide uno nuevo.' });
            }
            await client.query('UPDATE auth_phone_changes SET consumed_at = NOW() WHERE id = $1', [change.id]);
            await client.query(
                `UPDATE users SET telefono = $2, whatsapp_verified = true, whatsapp_verified_by = 'perfil',
                        whatsapp_verified_at = NOW(), updated_at = NOW()
                 WHERE id = $1`,
                [userId, change.new_phone],
            );
            await client.query('COMMIT');
            oldPhone = change.old_phone;
            newPhone = change.new_phone;
            greeting = change.greeting_name;
        } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
        } finally {
            client.release();
        }
        // Aviso al número anterior: si no fue el socio, sabe que debe avisar.
        if (oldPhone && !sameMobile(oldPhone, newPhone)) {
            await this.messages.enqueue(oldPhone, buildAccessMessage('phone_changed', { firstName: greeting, phoneHint: phoneHint(newPhone) }))
                .catch(() => undefined);
        }
        return this.get(userId);
    }

    async createRequest(userId: string, body: { field: string; value: Record<string, unknown>; note?: string }) {
        const user = await this.loadUser(userId);
        const { field, value } = rule(() => cleanRequest(body.field, body.value, ecuadorToday()));
        const current = currentValue(user, field);
        if (JSON.stringify(current) === JSON.stringify(value)) throw new BadRequestException('Eso ya es lo que está registrado.');
        if (field === 'cedula') {
            const taken = await this.db.query('SELECT 1 FROM users WHERE cedula = $1 AND id <> $2 LIMIT 1', [(value as { cedula: string }).cedula, userId]);
            if (taken.rows.length) throw new ConflictException('Esa cédula ya está registrada en otra cuenta. Habla con la administración.');
        }
        try {
            await this.db.query(
                `INSERT INTO profile_change_requests (user_id, field, current_value, requested_value, note)
                 VALUES ($1, $2, $3::jsonb, $4::jsonb, $5)`,
                [userId, field, JSON.stringify(current), JSON.stringify(value), cleanNote(body.note)],
            );
        } catch (error) {
            if ((error as { code?: string })?.code === '23505') throw new ConflictException('Ya tienes una solicitud pendiente para ese dato.');
            throw error;
        }
        return this.get(userId);
    }

    async cancelRequest(userId: string, requestId: string) {
        const res = await this.db.query(
            `UPDATE profile_change_requests SET status = 'cancelled', resolved_at = NOW(), resolved_by = $2
             WHERE id = $1 AND user_id = $2 AND status = 'pending'`,
            [requestId, userId],
        );
        if (!res.rowCount) throw new NotFoundException('Esa solicitud ya no está pendiente.');
        return this.get(userId);
    }

    // ── Administración ──

    async listRequests(status: 'pending' | 'all' = 'pending') {
        const res = await this.db.query(
            `SELECT r.id, r.user_id, r.field, r.current_value, r.requested_value, r.note, r.status,
                    r.resolution_note, r.resolved_by, r.resolved_at, r.created_at,
                    ${fullNameSql('u')} AS full_name, u.cedula
             FROM profile_change_requests r JOIN users u ON u.id = r.user_id
             WHERE ($1 = 'all' OR r.status = 'pending')
             ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 200`,
            [status],
        );
        return (res.rows as Row[]).map((r) => ({
            id: r.id,
            userId: r.user_id,
            fullName: r.full_name,
            cedula: r.cedula,
            field: r.field,
            currentValue: r.current_value,
            requestedValue: r.requested_value,
            note: r.note,
            status: r.status,
            resolutionNote: r.resolution_note,
            resolvedBy: r.resolved_by,
            resolvedAt: r.resolved_at ? new Date(r.resolved_at as Date).toISOString() : null,
            createdAt: new Date(r.created_at as Date).toISOString(),
        }));
    }

    /** Aprobar aplica el cambio en la misma transacción que cierra la solicitud. */
    async resolveRequest(requestId: string, approve: boolean, actor: string, note?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const request = (await client.query(
                `SELECT r.id, r.user_id, r.field, r.requested_value, u.password_set_at IS NOT NULL AS password_set
                 FROM profile_change_requests r JOIN users u ON u.id = r.user_id
                 WHERE r.id = $1 AND r.status = 'pending' FOR UPDATE OF r`,
                [requestId],
            )).rows[0] as { id: string; user_id: string; field: ProfileField; requested_value: Record<string, string | null>; password_set: boolean } | undefined;
            if (!request) throw new NotFoundException('Esa solicitud ya no está pendiente.');
            if (approve) await applyRequest(client, request);
            await client.query(
                `UPDATE profile_change_requests SET status = $2, resolution_note = $3, resolved_by = $4, resolved_at = NOW()
                 WHERE id = $1`,
                [requestId, approve ? 'approved' : 'rejected', cleanNote(note), actor],
            );
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            if ((error as { code?: string })?.code === '23505') throw new ConflictException('Esa cédula ya está registrada en otra cuenta.');
            throw error;
        } finally {
            client.release();
        }
        return { success: true };
    }
}

function currentValue(user: ProfileUser, field: ProfileField): unknown {
    switch (field) {
        case 'fecha_nacimiento': return { fecha_nacimiento: user.fecha_nacimiento };
        case 'sexo': return { sexo: user.sexo };
        case 'nombres': return { first_name: user.first_name, middle_name: user.middle_name, last_name: user.last_name, second_last_name: user.second_last_name };
        case 'cedula': return { cedula: user.cedula };
    }
}

async function applyRequest(
    client: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    request: { user_id: string; field: ProfileField; requested_value: Record<string, string | null>; password_set: boolean },
) {
    const v = request.requested_value;
    switch (request.field) {
        case 'fecha_nacimiento':
            await client.query('UPDATE users SET fecha_nacimiento = $2, updated_at = NOW() WHERE id = $1', [request.user_id, v.fecha_nacimiento]);
            return;
        case 'sexo':
            await client.query('UPDATE users SET sexo = $2, updated_at = NOW() WHERE id = $1', [request.user_id, v.sexo]);
            return;
        case 'nombres':
            await client.query(
                `UPDATE users SET first_name = $2, middle_name = $3, second_name = $4, second_last_name = $5, updated_at = NOW()
                 WHERE id = $1`,
                [request.user_id, v.first_name, v.middle_name, v.last_name, v.second_last_name],
            );
            return;
        case 'cedula':
            await client.query('UPDATE users SET cedula = $2, updated_at = NOW() WHERE id = $1', [request.user_id, v.cedula]);
            // Quien aún entra con la contraseña provisional (su cédula) sigue entrando con la nueva.
            if (!request.password_set && v.cedula) {
                await client.query('UPDATE users SET password = $2 WHERE id = $1', [request.user_id, await bcrypt.hash(v.cedula, 10)]);
            }
            return;
    }
}
