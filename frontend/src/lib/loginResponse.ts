/**
 * Lo que el navegador recibe y guarda de un ingreso.
 *
 * El backend devuelve el JWT y la fila completa del socio (cédula, teléfono, correo, fecha
 * de nacimiento…). El JWT ya va en la cookie httpOnly `soma_session`, y las páginas del
 * socio solo leen `id` y `first_name` de `localStorage.soma_user`, que persiste en un
 * teléfono compartido si la sesión vence sin pulsar «Cerrar sesión». Al navegador solo
 * le llega lo que usa.
 */

export interface StoredUser {
    id: string;
    first_name: string;
    /** Apodo del perfil (docs/perfil.md): si existe, es el nombre del saludo. */
    nickname?: string | null;
    /** Avatar elegido en el perfil (id de la galería, `public/avatars/<id>.svg`). */
    avatar?: string | null;
}

/** El nombre con que la página saluda: el apodo tal cual, o el primer nombre bien escrito. */
export function greetingOf(user: { first_name?: unknown; nickname?: unknown } | null | undefined): string {
    const nickname = typeof user?.nickname === 'string' ? user.nickname.trim() : '';
    if (nickname) return nickname;
    const first = String(user?.first_name || '').trim().split(/\s+/)[0] || '';
    return first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : '';
}

/** Recorta un usuario a lo que se guarda en `localStorage.soma_user`. */
export function storedUserFrom(user: unknown): StoredUser | null {
    if (!user || typeof user !== 'object') return null;
    const { id, first_name, nickname, avatar } = user as { id?: unknown; first_name?: unknown; nickname?: unknown; avatar?: unknown };
    if (typeof id !== 'string' || !id) return null;
    return {
        id,
        first_name: typeof first_name === 'string' ? first_name : '',
        nickname: typeof nickname === 'string' && nickname.trim() ? nickname.trim() : null,
        avatar: typeof avatar === 'string' && avatar ? avatar : null,
    };
}

/** Respuesta del login sin el token y con el usuario recortado. */
export function loginResponseForBrowser(data: unknown): unknown {
    if (!data || typeof data !== 'object') return data;
    const rest: Record<string, unknown> = { ...(data as Record<string, unknown>) };
    delete rest.token;
    if ('user' in rest) rest.user = storedUserFrom(rest.user);
    return rest;
}
