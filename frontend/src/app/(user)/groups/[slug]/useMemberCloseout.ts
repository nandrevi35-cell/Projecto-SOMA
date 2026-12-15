import { accountQuery } from '@/lib/memberAccount';
import { useCachedResource } from '@/lib/memoryCache';
import type { MemberCloseout } from '@/lib/memberCloseout';

// El cierre del año del socio. El backend lo identifica por el JWT y solo responde montos
// después de aprobar el cierre; si algo falla, la tarjeta simplemente no aparece.
export function useMemberCloseout(slug: string | undefined, account: string | null = null) {
    const { data } = useCachedResource<MemberCloseout | null>(slug ? `closeout:${slug}:${account ?? ''}` : null, async () => {
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug ?? '')}/closeout${accountQuery(account)}`, { cache: 'no-store' });
        return res.ok ? ((await res.json()) as MemberCloseout | null) : null;
    });
    return data ?? null;
}
