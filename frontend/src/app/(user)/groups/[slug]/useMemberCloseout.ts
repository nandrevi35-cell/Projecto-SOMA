import { useEffect, useState } from 'react';
import type { MemberCloseout } from '@/lib/memberCloseout';

// El cierre del año del socio. El backend lo identifica por el JWT y solo responde montos
// después de aprobar el cierre; si algo falla, la tarjeta simplemente no aparece.
export function useMemberCloseout(slug: string | undefined) {
    const [data, setData] = useState<MemberCloseout | null>(null);
    useEffect(() => {
        if (!slug) return;
        let alive = true;
        fetch(`/api/user/groups/${encodeURIComponent(slug)}/closeout`, { cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : null))
            .then((body: MemberCloseout | null) => { if (alive) setData(body); })
            .catch(() => { if (alive) setData(null); });
        return () => { alive = false; };
    }, [slug]);
    return data;
}
