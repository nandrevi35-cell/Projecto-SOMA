import { BadRequestException } from '@nestjs/common';

/**
 * Límites del acceso (migración 1789190000000_auth-hardening). Todo tolera que la migración
 * aún no esté aplicada: sin la columna o la tabla (42703 / 42P01) se comporta como antes.
 */

/** Un único mensaje para cualquier fallo de credenciales: no revela si la cédula existe,
 * cuál es el usuario del administrador ni si la cuenta está en pausa. */
export const INVALID_CREDENTIALS_MESSAGE =
    'Cédula o contraseña incorrecta. Si fallas 5 veces seguidas, el ingreso se pausa 15 minutos.';

/** Fallos seguidos antes de pausar el ingreso de una cuenta, y cuánto dura la pausa. */
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 15;

/** Códigos de recuperación por WhatsApp: espera entre pedidos (igual que el botón «Reenviar
 * código»), máximo por cédula y día, y máximo de todo SOMA por día (el tope de WhatsApp es 100 y
 * lo comparten los recordatorios y confirmaciones: los códigos no pueden quedarse con todo). */
export const RECOVERY_COOLDOWN_SECONDS = 60;
export const RECOVERY_MAX_PER_USER_PER_DAY = 5;
export const RECOVERY_MAX_PER_DAY = 40;

/** Intentos fallidos permitidos por código antes de invalidarlo. */
export const MAX_RECOVERY_ATTEMPTS = 5;

export function isMissingSchema(error: unknown): boolean {
    const code = (error as { code?: string } | null)?.code;
    return code === '42703' || code === '42P01';
}

/** Día calendario de Ecuador (YYYY-MM-DD) del reloj REAL: es una regla de seguridad. */
export function ecuadorDay(date = new Date()): string {
    return ECUADOR_DAY.format(date);
}
const ECUADOR_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' });

/** La contraseña no puede contener la cédula (la regla estaba solo en el formulario). */
export function assertPasswordNotCedula(password: unknown, cedula: unknown): void {
    const digits = typeof cedula === 'string' ? cedula.trim() : '';
    if (digits && typeof password === 'string' && password.includes(digits)) {
        throw new BadRequestException('La contraseña no puede contener tu número de cédula.');
    }
}

type Row = Record<string, unknown>;
export interface Queryable {
    query(sql: string, params?: unknown[]): Promise<{ rows: Row[]; rowCount?: number | null }>;
}

/** ¿El ingreso de esta cuenta está en pausa por demasiados fallos? */
export async function isLoginLocked(db: Queryable, subject: string): Promise<boolean> {
    try {
        const result = await db.query(
            'SELECT locked_until > NOW() AS locked FROM auth_login_failures WHERE subject = $1',
            [subject],
        );
        return result.rows[0]?.locked === true;
    } catch (error) {
        if (isMissingSchema(error)) return false;
        throw error;
    }
}

/**
 * Suma un fallo (los de hace más de 15 minutos ya no cuentan) y, al llegar a 5, pausa la
 * cuenta 15 minutos y reinicia el contador. Atómico: varios intentos a la vez no se pisan.
 */
export async function recordLoginFailure(db: Queryable, subject: string): Promise<void> {
    try {
        const result = await db.query(
            `INSERT INTO auth_login_failures (subject, failures, updated_at) VALUES ($1, 1, NOW())
             ON CONFLICT (subject) DO UPDATE SET
                failures = CASE WHEN auth_login_failures.updated_at < NOW() - make_interval(mins => $2::int)
                                THEN 1 ELSE auth_login_failures.failures + 1 END,
                updated_at = NOW()
             RETURNING failures`,
            [subject, LOGIN_LOCK_MINUTES],
        );
        const failures = Number(result.rows[0]?.failures ?? 0);
        if (failures >= LOGIN_MAX_FAILURES) {
            await db.query(
                `UPDATE auth_login_failures
                 SET locked_until = NOW() + make_interval(mins => $2::int), failures = 0, updated_at = NOW()
                 WHERE subject = $1`,
                [subject, LOGIN_LOCK_MINUTES],
            );
        }
    } catch (error) {
        if (!isMissingSchema(error)) throw error;
    }
}

/** Un ingreso correcto o una contraseña nueva borran los fallos y la pausa. */
export async function clearLoginFailures(db: Queryable, subject: string): Promise<void> {
    try {
        await db.query('DELETE FROM auth_login_failures WHERE subject = $1', [subject]);
    } catch (error) {
        if (!isMissingSchema(error)) throw error;
    }
}
