/**
 * Nombre COMPLETO de una persona en todos los paneles: «Apellidos - Nombres»
 * («Andrade Vélez - Nixon Josué»). Es el mismo formato que `formatMemberName` del frontend
 * (frontend/src/lib/memberName.ts). Nunca solo el primer nombre y el primer apellido: en los
 * grupos hay familias con nombres y apellidos repetidos. Los saludos de WhatsApp («Hola, Ana»)
 * sí usan el primer nombre.
 *
 * `users.second_name` es el PRIMER apellido (el frontend lo llama `last_name`).
 */
export const fullNameSql = (alias = 'u'): string =>
    `NULLIF(CONCAT_WS(' - ', NULLIF(TRIM(CONCAT_WS(' ', NULLIF(TRIM(${alias}.second_name), ''), NULLIF(TRIM(${alias}.second_last_name), ''))), ''), NULLIF(TRIM(CONCAT_WS(' ', NULLIF(TRIM(${alias}.first_name), ''), NULLIF(TRIM(${alias}.middle_name), ''))), '')), '')`;

export interface NameParts {
    first_name?: string | null;
    middle_name?: string | null;
    /** Primer apellido (columna `second_name`, alias habitual `last_name`). */
    last_name?: string | null;
    second_name?: string | null;
    second_last_name?: string | null;
}

const clean = (parts: Array<string | null | undefined>) => parts.map((p) => (p || '').trim()).filter(Boolean).join(' ');

export function formatFullName(p: NameParts): string {
    const surnames = clean([p.last_name ?? p.second_name, p.second_last_name]);
    const names = clean([p.first_name, p.middle_name]);
    return [surnames, names].filter(Boolean).join(' - ');
}
