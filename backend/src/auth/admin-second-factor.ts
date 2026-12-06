import { BadRequestException } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { isMissingSchema, type Queryable } from './auth-limits';

/**
 * Segundo factor del administrador (migración 1789200000000).
 *
 * El admin es una sola cuenta con poder sobre todo el dinero, y antes bastaba su contraseña.
 * Ahora, tras la contraseña correcta, SOMA envía un código de 6 dígitos al WhatsApp del
 * administrador (ADMIN_WHATSAPP_PHONE) y el ingreso se completa con ese código.
 *
 * - Activo cuando ADMIN_WHATSAPP_PHONE está configurado. `ADMIN_2FA=off` lo apaga (salida de
 *   emergencia si WhatsApp está caído: se cambia la variable en Dokploy y se redespliega).
 * - Sin la tabla (migración aún sin aplicar) el admin entra solo con contraseña, como antes.
 * - El código vence en 5 minutos, admite 5 intentos y se guarda solo como HMAC ligado al
 *   desafío (clave JWT_SECRET), igual que los códigos de recuperación de los socios.
 */
export const ADMIN_CODE_MINUTES = 5;
export const ADMIN_CODE_MAX_ATTEMPTS = 5;

export const SECOND_FACTOR_MESSAGE =
    'Te enviamos un código de 6 dígitos al WhatsApp de administración. Escríbelo para terminar de entrar.';
export const INVALID_CODE_MESSAGE = 'Código incorrecto o vencido. Vuelve a ingresar la contraseña para recibir otro.';

export function adminSecondFactorPhone(env: NodeJS.ProcessEnv = process.env): string | null {
    if ((env.ADMIN_2FA || '').trim().toLowerCase() === 'off') return null;
    const phone = (env.ADMIN_WHATSAPP_PHONE || '').trim();
    return phone || null;
}

function hashCode(challengeId: string, code: string): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET no configurado');
    return createHmac('sha256', secret).update(`admin-login:${challengeId}:${code}`).digest('hex');
}

export interface AdminChallenge {
    challengeId: string;
    code: string;
}

/**
 * Crea el desafío (borrando los anteriores del admin) y devuelve el código para enviarlo.
 * `null` si la tabla no existe todavía.
 */
export async function createAdminChallenge(db: Queryable): Promise<AdminChallenge | null> {
    const code = randomInt(100000, 1000000).toString();
    try {
        await db.query(`DELETE FROM auth_login_challenges WHERE subject = 'admin'`);
        const created = await db.query(
            `INSERT INTO auth_login_challenges (subject, code_hash, expires_at)
             VALUES ('admin', 'pendiente', NOW() + make_interval(mins => $1::int)) RETURNING id`,
            [ADMIN_CODE_MINUTES],
        );
        const challengeId = (created.rows[0] as { id?: string } | undefined)?.id ?? '';
        if (!challengeId) throw new Error('No se pudo crear el desafío');
        await db.query('UPDATE auth_login_challenges SET code_hash = $2 WHERE id = $1', [challengeId, hashCode(challengeId, code)]);
        return { challengeId, code };
    } catch (error) {
        if (isMissingSchema(error)) return null;
        throw error;
    }
}

/**
 * Comprueba el código. Cada fallo suma un intento; al quinto, o vencido, el desafío se
 * borra y hay que volver a entrar con la contraseña. Uno correcto también se borra (un uso).
 */
export async function verifyAdminChallenge(db: Queryable, challengeId: string, code: string): Promise<void> {
    if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) throw new BadRequestException(INVALID_CODE_MESSAGE);
    const found = await db.query(
        `SELECT code_hash, attempts, expires_at > NOW() AS alive FROM auth_login_challenges
         WHERE id = $1 AND subject = 'admin'`,
        [challengeId],
    );
    const row = found.rows[0] as { code_hash: string; attempts: number; alive: boolean } | undefined;
    if (!row) throw new BadRequestException(INVALID_CODE_MESSAGE);

    const expected = Buffer.from(hashCode(challengeId, code), 'hex');
    const stored = Buffer.from(row.code_hash, 'hex');
    const matches = stored.length === expected.length && timingSafeEqual(stored, expected);

    if (matches && row.alive && Number(row.attempts) < ADMIN_CODE_MAX_ATTEMPTS) {
        await db.query('DELETE FROM auth_login_challenges WHERE id = $1', [challengeId]);
        return;
    }
    if (!row.alive || Number(row.attempts) + 1 >= ADMIN_CODE_MAX_ATTEMPTS) {
        await db.query('DELETE FROM auth_login_challenges WHERE id = $1', [challengeId]);
    } else {
        await db.query('UPDATE auth_login_challenges SET attempts = attempts + 1 WHERE id = $1', [challengeId]);
    }
    throw new BadRequestException(INVALID_CODE_MESSAGE);
}
