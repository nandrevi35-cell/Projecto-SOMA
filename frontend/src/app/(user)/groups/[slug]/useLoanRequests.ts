import { useCallback } from 'react';
import { useCachedResource } from '@/lib/memoryCache';
import { apiErrorMessage, loanRequestPayload } from '@/lib/apiPayloads';
import type { MemberLoanRequests } from '@/lib/loanRequests';

// Solicitudes de préstamo del socio en este grupo. El backend identifica al socio por el JWT
// de la sesión; aquí no se manda ningún userId.
export function useLoanRequests(slug: string | undefined) {
    // Caché en memoria (lib/memoryCache.ts): Inicio y Préstamo comparten la misma consulta.
    const resource = useCachedResource<MemberLoanRequests>(slug ? `loan-requests:${slug}` : null, async () => {
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug ?? '')}/loan-requests`, { cache: 'no-store' });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No pudimos cargar tus solicitudes de préstamo.'));
        return body as MemberLoanRequests;
    });
    const data = resource.data ?? null;
    const { loading, error } = resource;
    const refresh = resource.refresh;

    const create = useCallback(async (form: { amount: number; termMonths: number; reason: string }) => {
        if (!slug || !data) throw new Error('Grupo no disponible');
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug)}/loan-requests`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(loanRequestPayload({ groupId: data.groupId, ...form })),
        });
        const body = await res.json().catch(() => null);
        await refresh();
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo enviar la solicitud.'));
    }, [slug, data, refresh]);

    const cancel = useCallback(async (id: string) => {
        const res = await fetch(`/api/user/loan-requests/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
        const body = await res.json().catch(() => null);
        await refresh();
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo cancelar la solicitud.'));
    }, [refresh]);

    return { data, loading, error, refresh, create, cancel };
}
