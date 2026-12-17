import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Reglas puras del perfil del socio (docs/perfil.md). Lo que cuenta tiempo usa el reloj REAL
 * (seguridad, nunca TimeService).
 */

/** Galería de avatares de SOMA (frontend/public/avatars/<id>.svg y mobile/assets/avatars/<id>.png). */
export const AVATAR_IDS = [
    'frasco', 'semilla', 'sol', 'montana', 'buho', 'gato',
    'zorro', 'colibri', 'pez', 'cactus', 'luna', 'abeja',
] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];

export const NICKNAME_MAX = 30;

/** El código para el WhatsApp nuevo: 10 minutos, 5 intentos, uno por minuto, 5 por día. */
export const PHONE_CODE_MINUTES = 10;
export const PHONE_CODE_ATTEMPTS = 5;
export const PHONE_RESEND_SECONDS = 60;
export const PHONE_MAX_PER_USER_PER_DAY = 5;
export const PHONE_MAX_PER_DAY = 40;

export type ProfileField = 'fecha_nacimiento' | 'sexo' | 'nombres' | 'cedula';
export const PROFILE_FIELDS: readonly ProfileField[] = ['fecha_nacimiento', 'sexo', 'nombres', 'cedula'];

export class ProfileRuleError extends Error {}

/**
 * El apodo: letras (con tildes), espacios, punto, apóstrofo y guion; hasta 30. Vacío = sin apodo
 * (`null`, vuelve el primer nombre). Nunca lleva formato de WhatsApp ni emojis: va dentro de
 * los saludos.
 */
export function cleanNickname(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string') throw new ProfileRuleError('El apodo no es válido.');
    const text = value.replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (text.length > NICKNAME_MAX) throw new ProfileRuleError(`El apodo puede tener hasta ${NICKNAME_MAX} letras.`);
    if (!/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(text)) {
        throw new ProfileRuleError('El apodo solo puede tener letras, espacios, puntos y guiones.');
    }
    return text;
}

export function cleanAvatar(value: unknown): AvatarId | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'string' && (AVATAR_IDS as readonly string[]).includes(value)) return value as AvatarId;
    throw new ProfileRuleError('Ese avatar no existe.');
}

export function cleanEmail(value: unknown): string {
    const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (text.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text)) {
        throw new ProfileRuleError('Escribe un correo válido, por ejemplo nombre@gmail.com.');
    }
    return text;
}

/** Celular de Ecuador como se guarda en `users.telefono`: 09 + 8 dígitos. */
export function cleanMobile(value: unknown): string {
    let digits = typeof value === 'string' ? value.replace(/\D/g, '') : '';
    if (/^5939\d{8}$/.test(digits)) digits = '0' + digits.slice(3);
    if (/^9\d{8}$/.test(digits)) digits = '0' + digits;
    if (!/^09\d{8}$/.test(digits)) throw new ProfileRuleError('El celular debe empezar con 09 y tener 10 dígitos.');
    return digits;
}

/** El mismo número escrito de dos formas (0991… y 593991…). */
export function sameMobile(a: string | null | undefined, b: string | null | undefined): boolean {
    const norm = (v: string | null | undefined) => {
        try { return cleanMobile(v ?? ''); } catch { return null; }
    };
    const x = norm(a);
    return x !== null && x === norm(b);
}

const NAME_PART = /^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,49}$/u;

function namePart(value: unknown, label: string, required: boolean): string | null {
    const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    if (!text) {
        if (required) throw new ProfileRuleError(`Escribe tu ${label}.`);
        return null;
    }
    if (!NAME_PART.test(text)) throw new ProfileRuleError(`Tu ${label} solo puede tener letras.`);
    return text;
}

/** Fecha real YYYY-MM-DD entre hace 110 años y hoy (día de Ecuador). */
export function cleanBirthDate(value: unknown, today: string): string {
    const text = typeof value === 'string' ? value.trim() : '';
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
    if (!match || !date || date.toISOString().slice(0, 10) !== text) throw new ProfileRuleError('Escribe una fecha válida.');
    const minYear = Number(today.slice(0, 4)) - 110;
    if (text > today || Number(match[1]) < minYear) throw new ProfileRuleError('Esa fecha de nacimiento no es posible.');
    return text;
}

export type RequestedValue =
    | { fecha_nacimiento: string }
    | { sexo: 'F' | 'M' }
    | { first_name: string; middle_name: string | null; last_name: string; second_last_name: string | null }
    | { cedula: string };

/** Lo que el socio pide cambiar, validado; la administración lo aprueba y se aplica tal cual. */
export function cleanRequest(field: unknown, value: unknown, today: string): { field: ProfileField; value: RequestedValue } {
    if (!(PROFILE_FIELDS as readonly unknown[]).includes(field)) throw new ProfileRuleError('Ese dato no se puede cambiar así.');
    const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    switch (field as ProfileField) {
        case 'fecha_nacimiento':
            return { field: 'fecha_nacimiento', value: { fecha_nacimiento: cleanBirthDate(v.fecha_nacimiento, today) } };
        case 'sexo':
            if (v.sexo !== 'F' && v.sexo !== 'M') throw new ProfileRuleError('Elige mujer u hombre.');
            return { field: 'sexo', value: { sexo: v.sexo } };
        case 'nombres':
            return {
                field: 'nombres',
                value: {
                    first_name: namePart(v.first_name, 'primer nombre', true) as string,
                    middle_name: namePart(v.middle_name, 'segundo nombre', false),
                    last_name: namePart(v.last_name, 'primer apellido', true) as string,
                    second_last_name: namePart(v.second_last_name, 'segundo apellido', false),
                },
            };
        case 'cedula': {
            const cedula = typeof v.cedula === 'string' ? v.cedula.replace(/\D/g, '') : '';
            if (!/^\d{10}$/.test(cedula)) throw new ProfileRuleError('La cédula tiene 10 dígitos.');
            return { field: 'cedula', value: { cedula } };
        }
    }
}

export function cleanNote(value: unknown): string | null {
    const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    return text ? text.slice(0, 300) : null;
}

function hmacKey(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET no configurado');
    return secret;
}

/** El código va ligado al cambio y al número nuevo: con una copia de la base no se prueba offline. */
export function hashPhoneCode(changeId: string, phone: string, code: string): string {
    return createHmac('sha256', hmacKey()).update(`phone-change:${changeId}:${phone}:${code}`).digest('hex');
}

export function phoneCodeMatches(changeId: string, phone: string, stored: string, code: unknown): boolean {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
    const a = Buffer.from(hashPhoneCode(changeId, phone, code), 'hex');
    const b = Buffer.from(stored, 'hex');
    return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}
