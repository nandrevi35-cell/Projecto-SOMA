import { useCallback, useEffect, useState } from 'react';
import { apiErrorMessage, loanRequestPayload } from '@/lib/apiPayloads';
import type { MemberLoanRequests } from '@/lib/loanRequests';

// Solicitudes de préstamo del socio en este grupo. El backend identifica al socio por el JWT
// de la sesión; aquí no se manda ningún userId.
export function useLoanRequests(slug: string | undefined) {
    const [data, setData] = useState<MemberLoanRequests | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const refresh = useCallback(async () => {
        if (!slug) return;
        try {
            const res = await fetch(`/api/user/groups/${encodeURIComponent(slug)}/loan-requests`, { cache: 'no-store' });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No pudimos cargar tus solicitudes de préstamo.'));
            setData(body as MemberLoanRequests);
            setError('');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No pudimos cargar tus solicitudes de préstamo.');
        } finally {
            setLoading(false);
        }
    }, [slug]);

    useEffect(() => { refresh(); }, [refresh]);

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
