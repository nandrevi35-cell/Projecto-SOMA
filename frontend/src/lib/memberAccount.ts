import { useCallback, useSyncExternalStore } from 'react';
import { useCachedResource } from '@/lib/memoryCache';

/**
 * Cuenta adicional (docs/cuenta-adicional.md): un socio puede tener una cuenta más en el
 * grupo, sin inicio de sesión propio. La ve desde su panel eligiendo «Mi cuenta» o «Cuenta 2».
 * La elección se recuerda por grupo en este navegador; el backend comprueba en cada lectura
 * que la cuenta es de quien tiene la sesión.
 */
export interface ExtraAccount {
    id: string;
    /** «Cuenta 2». */
    label: string;
    fullName: string;
}

const KEY = (slug: string) => `soma_cuenta:${slug}`;
const EVENT = 'soma-cuenta';

function read(slug: string | undefined): string | null {
    if (!slug || typeof window === 'undefined') return null;
    try { return window.localStorage.getItem(KEY(slug)); } catch { return null; }
}

function subscribe(callback: () => void) {
    window.addEventListener(EVENT, callback);
    window.addEventListener('storage', callback);
    return () => {
        window.removeEventListener(EVENT, callback);
        window.removeEventListener('storage', callback);
    };
}

/** La cuenta elegida, solo si es una de las suyas (si no, la propia: null). Puro. */
export function selectedAccount(stored: string | null, accounts: ExtraAccount[]): ExtraAccount | null {
    return (stored && accounts.find((a) => a.id === stored)) || null;
}

/** `?cuenta=<id>` para los endpoints «mine» cuando se mira una cuenta adicional. */
export const accountQuery = (account: string | null | undefined): string => (account ? `?cuenta=${encodeURIComponent(account)}` : '');

export function useMemberAccount(slug: string | undefined) {
    const { data } = useCachedResource<ExtraAccount[]>(slug ? `extra-accounts:${slug}` : null, async () => {
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug ?? '')}/member-view`, { cache: 'no-store' });
        if (!res.ok) return [];
        const body = (await res.json().catch(() => null)) as { extraAccounts?: ExtraAccount[] } | null;
        return Array.isArray(body?.extraAccounts) ? body.extraAccounts : [];
    });
    const accounts = data ?? [];
    const stored = useSyncExternalStore(subscribe, () => read(slug), () => null);
    const selected = selectedAccount(stored, accounts);
    const select = useCallback((id: string | null) => {
        if (!slug) return;
        try {
            if (id) window.localStorage.setItem(KEY(slug), id);
            else window.localStorage.removeItem(KEY(slug));
        } catch { /* modo privado: la elección dura lo que la pestaña */ }
        window.dispatchEvent(new Event(EVENT));
    }, [slug]);
    // Mientras no se sabe qué cuentas tiene, se muestra la propia (nunca datos de otra).
    return { accounts, selected, select, ready: data !== undefined };
}
