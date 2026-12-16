import { createHash, createHmac, timingSafeEqual } from 'crypto';

/**
 * Reglas puras de la vinculación de la app (docs/vincular-cuenta.md). Todo lo que cuenta
 * tiempo usa el reloj REAL: es seguridad, no negocio (nunca TimeService).
 */

/** El código de WhatsApp vence a los 10 minutos y admite 5 intentos. */
export const LINK_CODE_MINUTES = 10;
export const LINK_CODE_ATTEMPTS = 5;
/** Espera entre dos códigos de la misma cuenta (el botón «Reenviar código»). */
export const LINK_RESEND_SECONDS = 60;
/** Códigos por cuenta y día, y de todo SOMA por día: el tope de WhatsApp es 100 al día y lo
 * comparten los recordatorios (los códigos de acceso no cuentan, pero no pueden agotarlo). */
export const LINK_MAX_PER_SUBJECT_PER_DAY = 6;
export const LINK_MAX_PER_DAY = 60;
/** PIN de 6 dígitos; al quinto fallo seguido la cuenta se desvincula de ese celular. */
export const PIN_LENGTH = 6;
export const PIN_MAX_FAILURES = 5;

function hmacKey(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET no configurado');
    return secret;
}

/** El código se guarda como HMAC ligado al desafío: con una copia de la base no se puede
 * probar offline (6 dígitos sin clave se recorren en un instante). */
export function hashLinkCode(challengeId: string, code: string): string {
    return createHmac('sha256', hmacKey()).update(`device-link:${challengeId}:${code}`).digest('hex');
}

function sameHex(a: string, b: string): boolean {
    const left = Buffer.from(a, 'hex');
    const right = Buffer.from(b, 'hex');
    return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

export function linkCodeMatches(challengeId: string, stored: string, code: unknown): boolean {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
    return sameHex(hashLinkCode(challengeId, code), stored);
}

/** El secreto del celular son 32 bytes aleatorios: basta un SHA-256 (no es una contraseña). */
export function hashDeviceSecret(secret: string): string {
    return createHash('sha256').update(`device-secret:${secret}`).digest('hex');
}

export function deviceSecretMatches(stored: string, secret: unknown): boolean {
    if (typeof secret !== 'string' || secret.length < 32 || secret.length > 128) return false;
    return sameHex(hashDeviceSecret(secret), stored);
}

/** Solo los 2 últimos dígitos: el socio reconoce su número sin exponerlo. */
export function phoneHint(phone: string | null | undefined): string {
    return String(phone || '').replace(/\D/g, '').slice(-2);
}

/** Nombre del celular para la lista de dispositivos (lo manda la app: se limpia y se corta). */
export function cleanDeviceName(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    // eslint-disable-next-line no-control-regex
    const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    return text || null;
}

/**
 * ¿PIN aceptable? 6 dígitos, no todos iguales ni una escalera (123456, 654321): son los
 * primeros que prueba quien encuentra un celular ajeno. Devuelve el motivo si no sirve.
 */
export function pinProblem(pin: unknown): string | null {
    if (typeof pin !== 'string' || !new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) {
        return `El PIN debe tener ${PIN_LENGTH} números.`;
    }
    if (/^(\d)\1+$/.test(pin)) return 'El PIN no puede repetir el mismo número.';
    const digits = pin.split('').map(Number);
    const steps = digits.slice(1).map((d, i) => d - digits[i]);
    if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) {
        return 'El PIN no puede ser una escalera como 123456.';
    }
    return null;
}

/** Intentos de código que quedan tras un fallo. */
export function attemptsLeft(attempts: number): number {
    return Math.max(0, LINK_CODE_ATTEMPTS - attempts);
}
