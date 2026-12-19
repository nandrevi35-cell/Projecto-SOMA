import { Injectable, BadRequestException, ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { SessionService } from './session.service';
import { DatabaseService } from '../database.service';
import * as bcrypt from 'bcrypt';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { WhatsAppService } from '../whatsapp.service';
import { TimeService } from '../time/time.service';
import { HumanizationService } from '../humanization/humanization.service';
import { MessageQueueService } from '../humanization/message-queue.service';
import {
    INVALID_CREDENTIALS_MESSAGE, MAX_RECOVERY_ATTEMPTS, RECOVERY_COOLDOWN_SECONDS, RECOVERY_MAX_PER_DAY,
    RECOVERY_MAX_PER_USER_PER_DAY, assertPasswordNotCedula, clearLoginFailures, ecuadorDay, isLoginLocked,
    isMissingSchema, recordLoginFailure,
} from './auth-limits';

// Flag to disable WhatsApp message sending (verification logic still works)
const DISABLE_WHATSAPP_MESSAGES = false;


/**
 * Lleva un número de WhatsApp a la forma internacional de un celular ecuatoriano
 * (5939XXXXXXXX). Devuelve null si no lo es — incluido el identificador interno "@lid" que
 * WhatsApp usa cuando oculta el teléfono: con eso no se puede comprobar el número.
 */
export function normalizeEcuadorMobile(value: string | null | undefined): string | null {
    const raw = String(value || '').trim();
    if (!raw || /@lid$/i.test(raw)) return null;
    let digits = raw.replace(/@.*/, '').replace(/\D/g, '');
    if (/^09\d{8}$/.test(digits)) digits = '593' + digits.slice(1);
    return /^5939\d{8}$/.test(digits) ? digits : null;
}

// Columnas que nunca salen en una respuesta (hash de contraseña y estado de los códigos).
const SECRET_USER_COLUMNS = [
    'password', 'recovery_token', 'recovery_expires_at', 'recovery_requested_at',
    'recovery_sends_day', 'recovery_sends_count', 'recovery_failures',
];

export function withoutSecrets<T extends Record<string, unknown> | undefined>(row: T): T {
    if (!row) return row;
    const copy: Record<string, unknown> = { ...row };
    for (const column of SECRET_USER_COLUMNS) delete copy[column];
    return copy as T;
}

/**
 * El nombre con que la página y la app saludan (docs/perfil.md): el apodo si el socio lo
 * escribió en su perfil, si no su primer nombre.
 */
export function greetingName(row: Record<string, unknown> | { nickname?: unknown; first_name?: unknown } | null | undefined): string {
    const r = row as { nickname?: unknown; first_name?: unknown } | null | undefined;
    const nickname = typeof r?.nickname === 'string' ? r.nickname.trim() : '';
    return nickname || (typeof r?.first_name === 'string' ? r.first_name : '');
}

/**
 * La cuenta que recibe quien abre sesión: sin secretos, con su nombre real y, aparte, el apodo
 * y el avatar del perfil (docs/perfil.md). Quien saluda elige: apodo si hay, si no el nombre.
 */
export function signedInUser<T extends Record<string, unknown>>(row: T): T {
    const nickname = typeof row.nickname === 'string' && row.nickname.trim() ? row.nickname.trim() : null;
    const avatar = typeof row.avatar === 'string' && row.avatar ? row.avatar : null;
    return { ...withoutSecrets(row), nickname, avatar };
}

export interface LoginUser extends Record<string, unknown> {
    id: string;
    password: string;
    is_soma?: boolean;
    account_owner_id?: string | null;
    password_set_at?: unknown;
    whatsapp_verified: boolean;
    is_active: boolean;
}

interface RecoveryUser {
    id: string;
    telefono: string | null;
    first_name: string | null;
    nickname?: string | null;
    second_name: string | null;
    recovery_token: string | null;
    recovery_expires_at: string | Date | null;
    password_set_at?: string | Date | null;
    // Columnas de 1789190000000_auth-hardening (undefined si la migración aún no se aplicó).
    recovery_requested_at?: string | Date | null;
    recovery_sends_day?: string | Date | null;
    recovery_sends_count?: number;
    recovery_failures?: number;
}

@Injectable()
export class AuthService {
    constructor(
        private db: DatabaseService,
        private whatsapp: WhatsAppService,
        private timeService: TimeService,
        private humanization: HumanizationService,
        private messageQueue: MessageQueueService,
        private sessions: SessionService,
    ) { }

    // Respaldo en memoria del contador de intentos por código, solo mientras la migración
    // 1789190000000 no esté aplicada (con ella el contador vive en users.recovery_failures).
    private readonly recoveryFailures = new Map<string, number>();

    /**
     * Verificación del número en el registro: el socio escribe "Mi cédula es: XXXXXXXXXX" al
     * WhatsApp de SOMA y n8n reenvía aquí la cédula y el número que la envió.
     *
     * Antes n8n marcaba verificada CUALQUIER cédula que llegara, sin mirar quién la mandaba:
     * alguien podía registrar el teléfono de otra persona (o uno inventado) y "verificarlo"
     * desde su propio WhatsApp — y a ese número sin verificar luego iban los códigos de
     * recuperación y los avisos. Ahora solo se verifica si el mensaje llega DESDE el número
     * registrado en la cuenta. Devuelve el texto que n8n envía de vuelta al remitente.
     */
    async verifyWhatsappNumber(input: { cedula: string; phone?: string | null; via?: 'whatsapp' | 'respaldo' }) {
        const result = await this.db.query(
            `SELECT id, first_name, to_jsonb(users) ->> 'nickname' AS nickname, second_name, telefono, whatsapp_verified FROM users WHERE cedula = $1`,
            [input.cedula],
        );
        const user = result.rows[0] as
            { id: string; first_name: string; nickname?: string | null; second_name: string; telefono: string | null; whatsapp_verified: boolean } | undefined;
        const sender = normalizeEcuadorMobile(input.phone);
        const reply = (type: 'success' | 'verified' | 'notfound' | 'phone_mismatch', phoneHint?: string) => ({
            ...this.humanization.getResponse(type, { firstName: greetingName(user) || 'socio', lastName: user?.second_name, phoneHint }),
            status: type,
        });

        if (!user) return reply('notfound');
        if (user.whatsapp_verified) return reply('verified');

        const registered = normalizeEcuadorMobile(user.telefono);
        if (!sender || !registered || sender !== registered) {
            return reply('phone_mismatch', sender && registered ? registered.slice(-2) : undefined);
        }

        // Solo la llamada que de verdad cambia el estado responde «verificado»: n8n y el respaldo
        // (WhatsappVerificationRecoveryService) pueden llegar a la vez con el mismo mensaje.
        const updated = await this.db.query(
            `UPDATE users SET whatsapp_verified = true, whatsapp_verified_at = NOW(), whatsapp_verified_by = $2, updated_at = NOW()
             WHERE id = $1 AND whatsapp_verified = false RETURNING id`,
            [user.id, input.via ?? 'whatsapp'],
        );
        return updated.rows.length ? reply('success') : reply('verified');
    }

    /**
     * El administrador marca el WhatsApp como verificado después de revisar en el celular de
     * SOMA que el mensaje «Mi cédula es…» vino del número registrado. Existe porque WhatsApp a
     * veces no entrega un mensaje al dispositivo vinculado (Evolution) aunque llegue al celular:
     * el 2026-12-14 dos socios quedaron sin poder entrar por eso. Queda registrado quién y cuándo.
     */
    async adminVerifyWhatsapp(id: string, actor: string) {
        const result = await this.db.query(
            `UPDATE users SET whatsapp_verified = true, whatsapp_verified_at = NOW(), whatsapp_verified_by = $2, updated_at = NOW()
             WHERE id = $1 AND whatsapp_verified = false AND COALESCE(is_soma, false) = false AND account_owner_id IS NULL
             RETURNING id`,
            [id, `admin:${actor}`],
        );
        if (result.rows.length) return { verified: true, changed: true };
        const exists = await this.db.query('SELECT whatsapp_verified FROM users WHERE id = $1', [id]);
        if (!exists.rows.length) throw new NotFoundException('Usuario no encontrado');
        return { verified: !!(exists.rows[0] as { whatsapp_verified: boolean }).whatsapp_verified, changed: false };
    }

    // El código se guarda como HMAC (clave = JWT_SECRET), nunca en texto plano: con una copia
    // de la base no se puede recuperar ni probar offline (6 dígitos serían triviales con un
    // hash sin clave). Ligado al usuario para que el mismo código no sirva en otra cuenta.
    private hashRecoveryCode(userId: string, code: string): string {
        const secret = process.env.JWT_SECRET;
        if (!secret) throw new Error('JWT_SECRET no configurado');
        return createHmac('sha256', secret).update(`recovery:${userId}:${code}`).digest('hex');
    }

    private recoveryCodeMatches(userId: string, stored: string | null, code: unknown): boolean {
        if (!stored || typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
        const expected = Buffer.from(this.hashRecoveryCode(userId, code), 'hex');
        const actual = Buffer.from(stored, 'hex');
        return actual.length === expected.length && timingSafeEqual(actual, expected);
    }

    async register(data: any) {
        // ... (existing register logic) ...
        const { cedula, email, password } = data;
        assertPasswordNotCedula(password, cedula);

        try {
            // Check if user exists
            const existingUser = await this.db.query(
                'SELECT * FROM users WHERE cedula = $1',
                [cedula]
            );

            // Nunca se devuelve la fila del usuario: es un endpoint público y antes cualquiera
            // que escribiera una cédula ajena (cuenta sin verificar) recibía su correo,
            // teléfono, fecha de nacimiento y hash de contraseña.
            if (existingUser.rows.length > 0) {
                const user = existingUser.rows[0] as { whatsapp_verified: boolean };
                if (user.whatsapp_verified) {
                    throw new BadRequestException('El usuario ya está registrado y verificado.');
                }
                return { success: true, message: 'Usuario existente' };
            }

            // Hash Password
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);

            // Create User using SIMULATED TIME
            const now = this.timeService.now();

            const result = await this.db.query(
                `INSERT INTO users (first_name, middle_name, second_name, second_last_name, cedula, fecha_nacimiento, telefono, email, password, whatsapp_verified, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, $10, $10)
         RETURNING id`,
                [data.first_name, data.middle_name, data.last_name, data.second_last_name, cedula, data.fechaNacimiento, data.telefono, email, hashedPassword, now]
            );

            const userId = (result.rows[0] as { id: string }).id;
            // Quien se registra crea su contraseña en el formulario: la cuenta nace activada.
            // Si la migración de password_set_at aún no se aplicó (minutos tras un deploy), se
            // omite sin romper el registro.
            await this.db.query('UPDATE users SET password_set_at = NOW() WHERE id = $1', [userId])
                .catch((error: { code?: string }) => { if (error?.code !== '42703') throw error; });
            const sexo = (data as { sexo?: unknown }).sexo;
            if (sexo === 'F' || sexo === 'M') {
                await this.db.query('UPDATE users SET sexo = $1 WHERE id = $2', [sexo, userId])
                    .catch((error: { code?: string }) => { if (error?.code !== '42703') throw error; });
            }

            return { success: true, userId };
        } catch (error) {
            if (error instanceof BadRequestException) {
                throw error;
            }
            // El detalle (restricciones, columnas) queda en el log, no en la respuesta pública.
            console.error('Error en registro:', error.message);
            throw new BadRequestException('No pudimos completar el registro. Revisa tus datos e inténtalo de nuevo.');
        }
    }

    // Público: lo consulta el registro cada 3 s esperando la verificación por WhatsApp.
    // Solo responde lo que ese flujo necesita; antes también devolvía el nombre, lo que lo
    // convertía en un buscador público de "cédula -> nombre".
    async checkStatus(cedula: string) {
        if (!/^\d{10}$/.test(cedula || '')) return { found: false };
        try {
            const result = await this.db.query(
                'SELECT whatsapp_verified FROM users WHERE cedula = $1',
                [cedula]
            );

            if (result.rows.length === 0) {
                return { found: false };
            }

            return {
                found: true,
                whatsapp_verified: result.rows[0].whatsapp_verified,
            };
        } catch (error) {
            console.error('Error checking status:', error);
            throw new BadRequestException('Error checking status');
        }
    }

    async login(body: { identifier?: unknown; password?: unknown } | undefined) {
        const checked = await this.verifyCredentials(body?.identifier, body?.password);
        if (checked.role === 'admin') {
            const token = await this.sessions.issue('admin', 'admin');
            return { success: true, role: 'admin', token };
        }
        const token = await this.sessions.issue(checked.user.id, 'user');
        return { success: true, role: 'user', token, user: signedInUser(checked.user) };
    }

    /**
     * Comprueba cédula (o el usuario del admin) y contraseña con TODAS las reglas del ingreso,
     * sin abrir sesión: la usan el ingreso y la vinculación de la app (device-link.service.ts),
     * así un celular nunca se vincula con menos controles que un ingreso normal.
     */
    async verifyCredentials(identifier: unknown, password: unknown): Promise<
        { role: 'admin'; subject: 'admin' } | { role: 'user'; subject: string; user: LoginUser }
    > {

        // Cualquier fallo de credenciales responde lo mismo (INVALID_CREDENTIALS_MESSAGE): antes
        // «Credenciales de administrador incorrectas» confirmaba el usuario del admin y
        // «Usuario no encontrado» / «Contraseña incorrecta» qué cédulas existen. Además, cada
        // cuenta se pausa 15 min tras 5 fallos seguidos (auth-limits.ts), aunque el atacante
        // rote IPs; durante la pausa ni la contraseña correcta entra.
        const invalid = () => new BadRequestException(INVALID_CREDENTIALS_MESSAGE);
        if (typeof identifier !== 'string' || typeof password !== 'string' || !password) throw invalid();

        // 1. Admin Login
        if (process.env.ADMIN_USERNAME && identifier === process.env.ADMIN_USERNAME) {
            if (await isLoginLocked(this.db, 'admin')) throw invalid();
            const isAdminMatch = await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH || '');
            if (!isAdminMatch) {
                await recordLoginFailure(this.db, 'admin');
                throw invalid();
            }
            await clearLoginFailures(this.db, 'admin');
            return { role: 'admin', subject: 'admin' };
        }

        // 2. User Login
        const result = await this.db.query('SELECT * FROM users WHERE cedula = $1', [identifier]);
        const user = result.rows[0] as LoginUser | undefined;

        // SOMA como socio y las cuentas adicionales no tienen sesión: las maneja su
        // responsable o su dueño (docs/cuenta-adicional.md).
        // Una cuenta cerrada a pedido del socio (docs/eliminar-cuenta.md) no vuelve a entrar.
        if (!user || user.is_soma || user.account_owner_id || isClosedAccount(user)) throw invalid();

        // Verify Password
        if (await isLoginLocked(this.db, user.id)) throw invalid();
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            await recordLoginFailure(this.db, user.id);
            throw invalid();
        }
        await clearLoginFailures(this.db, user.id);

        // Contraseña provisional (password_set_at NULL = la cédula, puesta por la administración;
        // docs/activacion-de-cuentas.md): con ella no se entra, se crea la propia en el mismo
        // momento (POST /auth/change-password). Sin códigos por WhatsApp (decisión 2026-12-15).
        // El código se llama ACTIVATION_REQUIRED porque la app Android ya lo conoce.
        // `undefined` = la columna aún no existe (migración sin aplicar): se ignora.
        if (user.password_set_at === null) {
            throw new BadRequestException({
                message: 'Por seguridad, crea tu propia contraseña para continuar.',
                code: 'ACTIVATION_REQUIRED',
            });
        }

        // Check Verifications
        if (!user.whatsapp_verified) {
            throw new BadRequestException('Debes verificar tu número de WhatsApp primero.');
        }

        if (!user.is_active) {
            throw new BadRequestException('Tu cuenta está en espera de aprobación administrativa.');
        }

        return { role: 'user', subject: user.id, user };
    }

    /**
     * Las reglas de una cuenta que ya pasó la contraseña, sin volver a pedirla: el ingreso con
     * huella o PIN de un celular vinculado las comprueba en cada entrada (una cuenta
     * suspendida o restablecida no entra por el celular).
     */
    async assertCanSignIn(subject: string, options: { ignoreLock?: boolean } = {}): Promise<{ role: 'admin' } | { role: 'user'; user: LoginUser }> {
        if (subject === 'admin') {
            if (!process.env.ADMIN_USERNAME) throw new BadRequestException(INVALID_CREDENTIALS_MESSAGE);
            if (!options.ignoreLock && await isLoginLocked(this.db, 'admin')) throw new BadRequestException(INVALID_CREDENTIALS_MESSAGE);
            return { role: 'admin' };
        }
        const result = await this.db.query('SELECT * FROM users WHERE id = $1', [subject]);
        const user = result.rows[0] as LoginUser | undefined;
        if (!user || user.is_soma || user.account_owner_id || isClosedAccount(user) || user.password_set_at === null || !user.whatsapp_verified || !user.is_active) {
            throw new BadRequestException(INVALID_CREDENTIALS_MESSAGE);
        }
        if (!options.ignoreLock && await isLoginLocked(this.db, user.id)) throw new BadRequestException(INVALID_CREDENTIALS_MESSAGE);
        return { role: 'user', user };
    }

    async getPendingUsers() {
        const result = await this.db.query(`
            SELECT u.id, u.first_name, u.middle_name, u.second_name as last_name, u.second_last_name, u.cedula, u.email, u.telefono, u.whatsapp_verified, u.is_active, u.fecha_nacimiento, to_jsonb(u)->>'sexo' AS sexo, u.created_at,
            array_remove(array_agg(DISTINCT sg.name), NULL) as group_names
            FROM users u
            LEFT JOIN group_members gm ON u.id = gm.user_id
            LEFT JOIN savings_groups sg ON gm.group_id = sg.id
            WHERE u.is_active = false AND NOT u.is_soma AND u.account_owner_id IS NULL AND to_jsonb(u)->>'closed_at' IS NULL
            GROUP BY u.id
            ORDER BY u.created_at DESC
        `);
        return result.rows;
    }

    async getAllUsers() {
        const result = await this.db.query(`
            SELECT u.id, u.first_name, u.middle_name, u.second_name as last_name, u.second_last_name, u.cedula, u.email, u.telefono, u.whatsapp_verified, u.is_active, u.fecha_nacimiento, to_jsonb(u)->>'sexo' AS sexo, u.created_at,
            array_remove(array_agg(DISTINCT sg.name), NULL) as group_names
            FROM users u
            LEFT JOIN group_members gm ON u.id = gm.user_id
            LEFT JOIN savings_groups sg ON gm.group_id = sg.id
            WHERE NOT u.is_soma AND u.account_owner_id IS NULL AND to_jsonb(u)->>'closed_at' IS NULL
            GROUP BY u.id
            ORDER BY u.second_name ASC, u.second_last_name ASC, u.first_name ASC
        `);
        return result.rows;
    }

    async approveUser(id: string) {
        // 1. Get user to send WhatsApp
        const userResult = await this.db.query('SELECT * FROM users WHERE id = $1', [id]);
        const user = userResult.rows[0];

        if (!user) throw new BadRequestException('Usuario no encontrado');

        // 2. Approve in DB
        const result = await this.db.query(
            'UPDATE users SET is_active = true WHERE id = $1 RETURNING *',
            [id]
        );

        // 3. Queue Humanized Notification (sequential delivery with random delays)
        if (user.telefono && !DISABLE_WHATSAPP_MESSAGES) {
            const humanResponse = this.humanization.getResponse('approval', {
                firstName: greetingName(user as Record<string, unknown>),
                lastName: user.second_name
            });

            // Add to queue - messages sent one by one with random delays between each
            void this.messageQueue.enqueue(user.telefono, humanResponse.text);
        }

        return { success: true, user: withoutSecrets(result.rows[0]) };
    }

    async suspendUser(id: string) {
        const result = await this.db.query(
            'UPDATE users SET is_active = false WHERE id = $1 RETURNING *',
            [id]
        );
        // Desactivar también cierra la sesión: antes la cuenta seguía entrando hasta 12 h.
        await this.revokeSessions([id]);
        return { success: true, user: withoutSecrets(result.rows[0]) };
    }

    // Suspender, borrar o restablecer la contraseña también desvincula sus celulares: con la
    // huella o el PIN se volvería a entrar sin conocer la contraseña nueva.
    private async revokeSessions(ids: string[], reason = 'cuenta') {
        if (!ids.length) return;
        await this.db.query('DELETE FROM auth_active_sessions WHERE subject = ANY($1::text[])', [ids]);
        await this.db.query(
            `UPDATE auth_device_links SET revoked_at = NOW(), revoked_reason = $2
             WHERE subject = ANY($1::text[]) AND revoked_at IS NULL`,
            [ids, reason],
        ).catch((error: unknown) => { if (!isMissingSchema(error)) throw error; });
    }

    async updateUser(id: string, data: any) {
        const { first_name, middle_name, last_name, second_last_name, cedula, email, telefono, fecha_nacimiento } = data;

        const now = this.timeService.now();
        const result = await this.db.query(
            `UPDATE users 
             SET first_name = $1, middle_name = $2, second_name = $3, second_last_name = $4, cedula = $5, email = $6, telefono = $7, fecha_nacimiento = $8, updated_at = $9
             WHERE id = $10
             RETURNING *`,
            [first_name, middle_name, last_name, second_last_name, cedula, email, telefono, fecha_nacimiento, now, id]
        );
        const sexo = (data as { sexo?: unknown }).sexo;
        if (sexo === 'F' || sexo === 'M' || sexo === null) {
            await this.db.query('UPDATE users SET sexo = $1 WHERE id = $2', [sexo, id])
                .catch((error: { code?: string }) => { if (error?.code !== '42703') throw error; });
        }
        return { success: true, user: withoutSecrets(result.rows[0]) };
    }

    async bulkApproveUsers(ids: string[]) {
        // 1. Get users to notify them (optional, maybe skip notification for bulk to avoid spamming or hit rate limits? 
        // Let's notify them one by one but catch errors so it doesn't fail the whole batch)

        // Transaction-like approach would be better, but simple loop is fine for this scale
        const results = [];
        for (const id of ids) {
            try {
                const res = await this.approveUser(id);
                results.push({ id, status: 'fulfilled', value: res });
            } catch (e) {
                results.push({ id, status: 'rejected', reason: e });
            }
        }
        return { success: true, results };
    }

    async bulkSuspendUsers(ids: string[]) {
        const result = await this.db.query(
            'UPDATE users SET is_active = false WHERE id = ANY($1) RETURNING id',
            [ids]
        );
        await this.revokeSessions(ids);
        return { success: true, updated: result.rowCount };
    }

    // --- RECOVERY LOGIC ---

    async recoverRequest(cedula: string) {
        const result = await this.db.query('SELECT * FROM users WHERE cedula = $1', [cedula]);
        const user = result.rows[0] as RecoveryUser | undefined;

        if (!user || (user as { is_soma?: boolean }).is_soma || (user as { account_owner_id?: string | null }).account_owner_id) {
            // Security: Don't reveal if user exists or not, but for UX we might want to say "Check your info"
            throw new BadRequestException('No encontramos un usuario con esa cédula.');
        }

        // La cuenta todavía no tiene contraseña propia: entra con su cédula (sin código; la
        // activación por código se quitó el 15 dic 2026, docs/activacion-de-cuentas.md).
        if (user.password_set_at === null) {
            throw new BadRequestException('Tu cuenta todavía no tiene contraseña propia: entra con tu número de cédula como usuario y como contraseña.');
        }

        if (!user.telefono) {
            throw new BadRequestException('El usuario no tiene un teléfono registrado.');
        }

        // 6 dígitos con un generador criptográfico (Math.random es predecible).
        const otp = randomInt(100000, 1000000).toString();

        // Caduca en 15 minutos de reloj REAL: es una regla de seguridad, no de negocio. Con el
        // reloj simulado, mover el Reloj Global dejaba códigos que no caducaban nunca o que
        // nacían caducados.
        const expiresAt = new Date(Date.now() + 15 * 60000);
        await this.storeRecoveryCode(user, this.hashRecoveryCode(user.id, otp), expiresAt);
        this.recoveryFailures.delete(user.id);

        // Send Humanized WhatsApp message
        if (!DISABLE_WHATSAPP_MESSAGES) {
            // Solo recuperación: una cuenta sin contraseña propia entra con su cédula (arriba).
            const humanResponse = this.humanization.getResponse('recovery', {
                firstName: greetingName(user),
                lastName: user.second_name || undefined,
                otp: otp
            });

            // Use the queue for consistent delivery (even for single messages)
            void this.messageQueue.enqueue(user.telefono, humanResponse.text);
        } else {
            console.log(`[DISABLED] Would send OTP ${otp} to ${user.telefono}`);
        }

        // Solo los 2 últimos dígitos: suficiente para que el socio reconozca su número sin
        // exponerlo a quien escriba una cédula ajena.
        return {
            success: true,
            message: 'Código enviado',
            phoneHint: String(user.telefono).replace(/\D/g, '').slice(-2),
        };
    }

    async recoverVerify(body: any) {
        const { cedula, otp, newPassword } = body;

        const result = await this.db.query('SELECT * FROM users WHERE cedula = $1', [cedula]);
        const user = result.rows[0] as RecoveryUser | undefined;

        if (!user || (user as { is_soma?: boolean }).is_soma || (user as { account_owner_id?: string | null }).account_owner_id) {
            throw new BadRequestException('Usuario no encontrado.');
        }

        // Validate Token
        if (!this.recoveryCodeMatches(user.id, user.recovery_token, otp)) {
            const failures = await this.countRecoveryFailure(user);
            if (user.recovery_token && failures >= MAX_RECOVERY_ATTEMPTS) {
                this.recoveryFailures.delete(user.id);
                await this.db.query(
                    'UPDATE users SET recovery_token = NULL, recovery_expires_at = NULL WHERE id = $1',
                    [user.id]
                );
                throw new BadRequestException('Demasiados intentos. Solicita un código nuevo.');
            }
            throw new BadRequestException('Código inválido.');
        }

        // Validate Expiration (reloj real, igual que al emitirlo)
        if (!user.recovery_expires_at || Date.now() > new Date(user.recovery_expires_at).getTime()) {
            throw new BadRequestException('El código ha expirado.');
        }
        this.recoveryFailures.delete(user.id);

        assertPasswordNotCedula(newPassword, cedula);

        // Update Password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        await this.db.query(
            'UPDATE users SET password = $1, recovery_token = NULL, recovery_expires_at = NULL WHERE id = $2',
            [hashedPassword, user.id]
        );
        // El socio fijó su propia contraseña: la cuenta queda activada (tolera la migración
        // aún sin aplicar) y se cierran las sesiones abiertas con la contraseña anterior.
        await this.db.query('UPDATE users SET password_set_at = NOW() WHERE id = $1', [user.id])
            .catch((error: { code?: string }) => { if (error?.code !== '42703') throw error; });
        await this.db.query('DELETE FROM auth_active_sessions WHERE subject = $1', [user.id]);
        // Quien demostró tener su WhatsApp ya no debe esperar la pausa por intentos fallidos.
        await clearLoginFailures(this.db, user.id);

        return { success: true, message: 'Contraseña actualizada correctamente.' };
    }

    /**
     * Guarda el código nuevo respetando los límites (auth-limits.ts): uno por minuto y 5 al día
     * por cédula, y 40 al día en todo SOMA. Antes no había límite por cédula: pedir códigos sin
     * parar agotaba el tope diario de WhatsApp (los códigos van con prioridad alta y cuentan en
     * el mismo tope de 100) y cada pedido reemplazaba el código del socio, que nunca podía
     * activar su cuenta. Sin la migración 1789190000000 se guarda como antes, sin límites.
     */
    private async storeRecoveryCode(user: RecoveryUser, token: string, expiresAt: Date) {
        if (user.recovery_sends_count === undefined) {
            await this.db.query(
                'UPDATE users SET recovery_token = $1, recovery_expires_at = $2 WHERE id = $3',
                [token, expiresAt, user.id],
            );
            return;
        }

        const today = ecuadorDay();
        const sentToday = await this.db.query(
            'SELECT COALESCE(SUM(recovery_sends_count), 0)::int AS total FROM users WHERE recovery_sends_day = $1::date',
            [today],
        );
        if (Number(sentToday.rows[0]?.total || 0) >= RECOVERY_MAX_PER_DAY) {
            throw new BadRequestException('Hoy ya se enviaron muchos códigos. Inténtalo de nuevo mañana o escribe a la administración.');
        }

        // Una sola sentencia comprueba la espera y el máximo diario y guarda el código: dos
        // pedidos simultáneos no pueden pasar los dos. El día va en su propio parámetro para
        // la asignación ($4) y para las comparaciones ($5).
        const stored = await this.db.query(
            `UPDATE users SET
                recovery_token = $1,
                recovery_expires_at = $2,
                recovery_requested_at = NOW(),
                recovery_failures = 0,
                recovery_sends_count = CASE WHEN recovery_sends_day = $5::date THEN recovery_sends_count + 1 ELSE 1 END,
                recovery_sends_day = $4::date
             WHERE id = $3
               AND (recovery_requested_at IS NULL OR recovery_requested_at <= NOW() - make_interval(secs => $6::int))
               AND (recovery_sends_day IS DISTINCT FROM $5::date OR recovery_sends_count < $7::int)
             RETURNING id`,
            [token, expiresAt, user.id, today, today, RECOVERY_COOLDOWN_SECONDS, RECOVERY_MAX_PER_USER_PER_DAY],
        );
        if (stored.rowCount === 0) {
            // La comparación de fechas la hace Postgres (una columna DATE llega a JS como Date
            // en la zona del proceso, y en producción esa zona es UTC, no Ecuador).
            const limit = await this.db.query(
                'SELECT (recovery_sends_day = $2::date AND recovery_sends_count >= $3::int) AS daily FROM users WHERE id = $1',
                [user.id, today, RECOVERY_MAX_PER_USER_PER_DAY],
            );
            const reachedDailyLimit = limit.rows[0]?.daily === true;
            throw new BadRequestException(reachedDailyLimit
                ? 'Ya pediste 5 códigos hoy. Usa el último que te llegó o inténtalo mañana.'
                : 'Ya te enviamos un código hace menos de un minuto. Revisa tu WhatsApp antes de pedir otro.');
        }
    }

    /** Suma un intento fallido al código vigente; en la base si la migración está aplicada. */
    private async countRecoveryFailure(user: RecoveryUser): Promise<number> {
        if (user.recovery_failures !== undefined) {
            try {
                const result = await this.db.query(
                    'UPDATE users SET recovery_failures = recovery_failures + 1 WHERE id = $1 RETURNING recovery_failures',
                    [user.id],
                );
                const failures = Number(result.rows[0]?.recovery_failures);
                if (Number.isFinite(failures)) return failures;
            } catch (error) {
                if (!isMissingSchema(error)) throw error;
            }
        }
        const failures = (this.recoveryFailures.get(user.id) || 0) + 1;
        this.recoveryFailures.set(user.id, failures);
        return failures;
    }

    // --- CONTRASEÑA ---

    /**
     * Cambiar la contraseña con la actual (docs/activacion-de-cuentas.md). Es el único camino:
     * quien entra con la contraseña provisional (su cédula) crea aquí la suya, y cualquier
     * socio puede cambiarla sabiendo la actual. Los fallos cuentan para la pausa de 15 min,
     * igual que el login, y responden el mismo mensaje.
     */
    async changePassword(body: { cedula: string; currentPassword: string; newPassword: string }) {
        const invalid = () => new BadRequestException(INVALID_CREDENTIALS_MESSAGE);
        const result = await this.db.query('SELECT * FROM users WHERE cedula = $1', [body.cedula]);
        const user = result.rows[0] as LoginUser | undefined;
        if (!user || user.is_soma || user.account_owner_id) throw invalid();
        if (await isLoginLocked(this.db, user.id)) throw invalid();
        if (!(await bcrypt.compare(body.currentPassword, user.password))) {
            await recordLoginFailure(this.db, user.id);
            throw invalid();
        }
        assertPasswordNotCedula(body.newPassword, body.cedula);
        if (body.newPassword === body.currentPassword) {
            throw new BadRequestException('La contraseña nueva tiene que ser distinta de la actual.');
        }
        const hashed = await bcrypt.hash(body.newPassword, 10);
        await this.db.query('UPDATE users SET password = $1, updated_at = NOW() WHERE id = $2', [hashed, user.id]);
        // La cuenta ya tiene su propia contraseña (tolera la migración aún sin aplicar) y se
        // cierran las sesiones abiertas con la anterior. Los celulares vinculados siguen: quien
        // cambia su contraseña sabiendo la actual es el dueño (docs/vincular-cuenta.md).
        await this.db.query('UPDATE users SET password_set_at = NOW() WHERE id = $1', [user.id])
            .catch((error: { code?: string }) => { if (error?.code !== '42703') throw error; });
        await this.db.query('DELETE FROM auth_active_sessions WHERE subject = $1', [user.id]);
        await clearLoginFailures(this.db, user.id);
        return { success: true, message: 'Contraseña actualizada correctamente.' };
    }

    /**
     * «Restablecer contraseña» de Usuarios: la contraseña vuelve a ser la cédula y al entrar
     * el socio crea la suya. Reemplaza al código por WhatsApp para quien la olvidó.
     */
    async resetPasswordToCedula(id: string) {
        const result = await this.db.query('SELECT id, cedula, is_soma, account_owner_id FROM users WHERE id = $1', [id]);
        const user = result.rows[0] as { id: string; cedula: string | null; is_soma: boolean; account_owner_id: string | null } | undefined;
        if (!user) throw new NotFoundException('Usuario no encontrado');
        if (user.is_soma || user.account_owner_id) throw new BadRequestException('Esta cuenta no tiene acceso propio.');
        if (!user.cedula || !/^\d{10}$/.test(user.cedula)) throw new BadRequestException('El usuario no tiene una cédula válida.');
        const hashed = await bcrypt.hash(user.cedula, 10);
        await this.db.query('UPDATE users SET password = $1, password_set_at = NULL, updated_at = NOW() WHERE id = $2', [hashed, id]);
        await this.revokeSessions([id], 'contraseña restablecida');
        await clearLoginFailures(this.db, id);
        return { success: true };
    }

    // Un socio con historial de dinero (pagos aplicados, ahorro reclasificado o préstamos)
    // no se puede borrar: DELETE FROM charges arrastra voucher_allocations en cascada, así
    // que el dinero cobrado desaparecía de los reportes y la liquidez del grupo y el
    // comprobante quedaba huérfano. Para dar de baja a alguien así está el panel de
    // Suspensión, que conserva el historial.
    private async assertNoFinancialHistory(client: PoolClient, ids: string[]) {
        // La cuenta de SOMA (socio ahorrador) y quien es su responsable en algún grupo no se
        // borran: el responsable se cambia antes en «SOMA como socio».
        const soma = await client.query(
            `SELECT u.is_soma FROM users u WHERE u.id = ANY($1::uuid[]) AND (u.is_soma OR EXISTS (
                SELECT 1 FROM group_members gm JOIN users s ON s.id = gm.user_id AND s.is_soma WHERE gm.family_head_id = u.id))`,
            [ids],
        );
        if ((soma.rows as Array<{ is_soma: boolean }>).some((row) => row.is_soma)) throw new ConflictException('La cuenta de SOMA no se puede eliminar.');
        if (soma.rows.length > 0) throw new ConflictException('Esa persona es responsable de SOMA en un grupo: cambia primero el responsable.');
        const extra = await client.query('SELECT 1 FROM users WHERE account_owner_id = ANY($1::uuid[]) LIMIT 1', [ids]);
        if (extra.rows.length > 0) throw new ConflictException('Esa persona tiene una cuenta adicional: quítala primero de su grupo.');
        const res = await client.query(
            `SELECT u.id, trim(concat_ws(' ', u.first_name, u.second_name)) AS name
             FROM users u
             WHERE u.id = ANY($1::uuid[]) AND (
                EXISTS (SELECT 1 FROM charges c WHERE c.user_id = u.id AND (
                    COALESCE(c.paid_amount, 0) <> 0
                    OR EXISTS (SELECT 1 FROM voucher_allocations va WHERE va.charge_id = c.id)))
                OR EXISTS (SELECT 1 FROM internal_transfers it WHERE it.from_user_id = u.id OR it.to_user_id = u.id)
                OR EXISTS (SELECT 1 FROM admin_fee_payout_items ap WHERE ap.user_id = u.id)
                OR EXISTS (SELECT 1 FROM loans l WHERE l.user_id = u.id))
             FOR UPDATE OF u`,
            [ids],
        );
        if (res.rows.length > 0) {
            const names = res.rows.map((r) => r.name || r.id).join(', ');
            throw new ConflictException(
                `No se puede eliminar a ${names}: tiene pagos o préstamos registrados. Suspéndelo desde el panel de Suspensión del grupo para conservar su historial.`,
            );
        }
    }

    async deleteUser(id: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await this.assertNoFinancialHistory(client, [id]);

            // Solo quedan cargos sin dinero aplicado (cuotas generadas y nunca pagadas).
            await client.query('DELETE FROM charges WHERE user_id = $1', [id]);

            // 3. Delete Group Memberships (Explicitly, although CASCADE should handle it)
            await client.query('DELETE FROM group_members WHERE user_id = $1', [id]);

            // 4. Delete User
            const result = await client.query('DELETE FROM users WHERE id = $1 RETURNING id', [id]);
            await client.query('DELETE FROM auth_active_sessions WHERE subject = $1', [id]);

            if (result.rowCount === 0) {
                throw new BadRequestException('Usuario no encontrado');
            }

            await client.query('COMMIT');
            return { success: true, message: 'Usuario y todos sus datos asociados eliminados correctamente.' };
        } catch (error) {
            await client.query('ROLLBACK');
            if (error instanceof HttpException) throw error;
            console.error('Error deleting user:', error);
            throw new BadRequestException('Error al eliminar usuario: ' + error.message);
        } finally {
            client.release();
        }
    }

    async bulkDeleteUsers(ids: string[]) {
        if (!ids || ids.length === 0) return { success: true, count: 0 };

        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            await this.assertNoFinancialHistory(client, ids);

            // Solo quedan cargos sin dinero aplicado (cuotas generadas y nunca pagadas).
            await client.query('DELETE FROM charges WHERE user_id = ANY($1)', [ids]);

            // 3. Delete Group Memberships
            await client.query('DELETE FROM group_members WHERE user_id = ANY($1)', [ids]);

            // 4. Delete Users
            const result = await client.query('DELETE FROM users WHERE id = ANY($1)', [ids]);
            await client.query('DELETE FROM auth_active_sessions WHERE subject = ANY($1::text[])', [ids]);

            await client.query('COMMIT');
            return {
                success: true,
                message: `${result.rowCount} usuarios y sus datos asociados eliminados correctamente.`,
                count: result.rowCount
            };
        } catch (error) {
            await client.query('ROLLBACK');
            if (error instanceof HttpException) throw error;
            console.error('Error in bulkDeleteUsers:', error);
            throw new BadRequestException('Error al realizar la eliminación masiva: ' + error.message);
        } finally {
            client.release();
        }
    }
}

/** Cuenta cerrada a pedido del socio (`users.closed_at`, docs/eliminar-cuenta.md). */
function isClosedAccount(user: object): boolean {
    const closed = (user as { closed_at?: unknown }).closed_at;
    return closed !== undefined && closed !== null;
}
