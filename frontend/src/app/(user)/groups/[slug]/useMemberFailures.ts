import { useCachedResource } from '@/lib/memoryCache';
import type { MemberFailures } from '@/lib/failedMonths';

export type MyFailures = MemberFailures & { year: number; status: string };

// Meses con atraso del socio (docs/meses-fallados.md). El backend lo identifica por el JWT;
// si algo falla, la tarjeta simplemente no aparece.
export function useMemberFailures(slug: string | undefined) {
    const { data } = useCachedResource<MyFailures | null>(slug ? `failed-months:${slug}` : null, async () => {
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug ?? '')}/failed-months`, { cache: 'no-store' });
        return res.ok ? ((await res.json()) as MyFailures | null) : null;
    });
    return data ?? null;
}
