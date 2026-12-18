// Copia en el navegador de lo último que llegó del servidor, para abrir el panel del socio al
// instante: la pantalla la muestra marcada «Actualizando…» mientras llegan los datos nuevos, que
// siempre la reemplazan (decisión del usuario, 2026-12-17). Nunca se usa en lugar del servidor
// para nada que se escriba. Vive en localStorage bajo `soma-copy:`, con la clave del recurso (que
// ya lleva el id del socio), y se borra al cerrar sesión y al entrar con otra cuenta.

const PREFIX = 'soma-copy:';
/** Una copia más vieja que esto no se muestra: mejor esperar que enseñar saldos de otra semana. */
export const MAX_COPY_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface SavedCopy<T> { data: T; savedAt: number }

export function readCopy<T>(key: string, now = Date.now()): SavedCopy<T> | null {
    try {
        const raw = localStorage.getItem(PREFIX + key);
        if (!raw) return null;
        const value = JSON.parse(raw) as SavedCopy<T>;
        if (typeof value?.savedAt !== 'number' || value.data === undefined) return null;
        if (now - value.savedAt > MAX_COPY_AGE_MS) {
            localStorage.removeItem(PREFIX + key);
            return null;
        }
        return value;
    } catch {
        return null;
    }
}

export function writeCopy(key: string, data: unknown, now = Date.now()): void {
    try {
        localStorage.setItem(PREFIX + key, JSON.stringify({ savedAt: now, data }));
    } catch {
        // Sin espacio o sin almacenamiento: el panel sigue, solo que sin copia.
    }
}

/** Borra todas las copias (cerrar sesión, entrar con otra cuenta). */
export function clearCopies(): void {
    try {
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(PREFIX)) keys.push(key);
        }
        for (const key of keys) localStorage.removeItem(key);
        localStorage.removeItem(OWNER);
    } catch {
        // sin almacenamiento
    }
}

const OWNER = 'soma-copy-owner';

/**
 * Al entrar: si es otra cuenta que la dueña de las copias, se borran todas antes de seguir. La
 * misma persona que vuelve a entrar (p. ej. tras cerrarse la sesión por inactividad) las conserva.
 */
export function claimCopies(userId: string | null): void {
    try {
        if (localStorage.getItem(OWNER) !== userId) clearCopies();
        if (userId) localStorage.setItem(OWNER, userId);
    } catch {
        // sin almacenamiento
    }
}
