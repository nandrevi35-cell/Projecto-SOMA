// El resumen del socio en un grupo (cargos + préstamos + config), en una llamada. Lo usan el panel
// del grupo (useMemberFinance) y «Mis grupos», que lo adelanta mientras el socio mira sus grupos,
// así al tocar uno ya está (lib/memoryCache.ts comparte la petición si todavía va en camino).
import { loadCache } from './memoryCache';

export const memberSummaryKey = (slug: string, userId: string) => `summary:${slug}:${userId}`;

export async function fetchMemberSummary<T>(slug: string, userId: string): Promise<T> {
    const res = await fetch(`/api/user/groups/details/${encodeURIComponent(slug)}/summary?userId=${encodeURIComponent(userId)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('No pudimos cargar tu información financiera.');
    return res.json() as Promise<T>;
}

/** Pide por adelantado el resumen de cada grupo, de a uno, cuando el navegador está libre. */
export function prefetchMemberSummaries(slugs: string[], userId: string): () => void {
    let cancelled = false;
    const run = async () => {
        for (const slug of slugs) {
            if (cancelled) return;
            await loadCache(memberSummaryKey(slug, userId), () => fetchMemberSummary(slug, userId), true).catch(() => undefined);
        }
    };
    const idle = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    const handle = idle ? idle(() => void run(), { timeout: 1500 }) : setTimeout(() => void run(), 300);
    return () => {
        cancelled = true;
        const cancel = (globalThis as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
        if (idle && cancel) cancel(handle as number);
        else clearTimeout(handle as ReturnType<typeof setTimeout>);
    };
}

// --- «Mis grupos» ---

export const memberGroupsKey = (userId: string) => `groups:${userId}`;
export const personalBalanceKey = (userId: string) => `personal-balance:${userId}`;

export async function fetchMemberGroups<T>(userId: string): Promise<T[]> {
    const res = await fetch(`/api/user/groups/user/${encodeURIComponent(userId)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('No pudimos cargar tus grupos.');
    return res.json() as Promise<T[]>;
}

/**
 * Saldo de su gestión personal, o null si no la tiene habilitada (404). Usa la ruta liviana
 * `balance`, no el panel entero: la tarjeta de «Mis grupos» y la barra lateral solo necesitan esto.
 */
export async function fetchPersonalBalance(): Promise<{ balance: number | null }> {
    const res = await fetch('/api/user/personal/balance', { cache: 'no-store' });
    if (res.status === 404 || res.status === 403) return { balance: null };
    if (!res.ok) throw new Error('No pudimos cargar tu saldo.');
    const body = await res.json();
    return { balance: Number(body?.personal_balance ?? 0) };
}
