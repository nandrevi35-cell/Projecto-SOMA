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
}

/** Recorta un usuario a lo que se guarda en `localStorage.soma_user`. */
export function storedUserFrom(user: unknown): StoredUser | null {
    if (!user || typeof user !== 'object') return null;
    const { id, first_name } = user as { id?: unknown; first_name?: unknown };
    if (typeof id !== 'string' || !id) return null;
    return { id, first_name: typeof first_name === 'string' ? first_name : '' };
}

/** Respuesta del login sin el token y con el usuario recortado. */
export function loginResponseForBrowser(data: unknown): unknown {
    if (!data || typeof data !== 'object') return data;
    const rest: Record<string, unknown> = { ...(data as Record<string, unknown>) };
    delete rest.token;
    if ('user' in rest) rest.user = storedUserFrom(rest.user);
    return rest;
}
