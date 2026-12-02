import { useEffect, useState } from 'react';
import type { MemberFailures } from '@/lib/failedMonths';

export type MyFailures = MemberFailures & { year: number; status: string };

// Meses con atraso del socio (docs/meses-fallados.md). El backend lo identifica por el JWT;
// si algo falla, la tarjeta simplemente no aparece.
export function useMemberFailures(slug: string | undefined) {
    const [data, setData] = useState<MyFailures | null>(null);
    useEffect(() => {
        if (!slug) return;
        let alive = true;
        fetch(`/api/user/groups/${encodeURIComponent(slug)}/failed-months`, { cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : null))
            .then((body: MyFailures | null) => { if (alive) setData(body); })
            .catch(() => { if (alive) setData(null); });
        return () => { alive = false; };
    }, [slug]);
    return data;
}
