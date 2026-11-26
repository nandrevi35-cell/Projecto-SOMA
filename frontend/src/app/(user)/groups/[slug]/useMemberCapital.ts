import { useCallback, useEffect, useState } from 'react';
import { apiErrorMessage, withdrawalRequestPayload } from '@/lib/apiPayloads';
import type { MemberCapital } from '@/lib/capitalBooks';

// Bolsas, depósitos y retiros de ahorro extra del socio (grupos 2027+). El backend lo identifica
// por el JWT de la sesión; aquí no se manda ningún userId.
export function useMemberCapital(slug: string | undefined) {
    const [data, setData] = useState<MemberCapital | null>(null);
    const [error, setError] = useState('');

    const refresh = useCallback(async () => {
        if (!slug) return;
        try {
            const res = await fetch(`/api/user/groups/${encodeURIComponent(slug)}/extra-savings`, { cache: 'no-store' });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No pudimos cargar tu capital.'));
            setData(body as MemberCapital);
            setError('');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No pudimos cargar tu capital.');
        }
    }, [slug]);
    useEffect(() => { refresh(); }, [refresh]);

    const requestWithdrawal = useCallback(async (form: { amount: number; reason: string }) => {
        if (!data?.groupId) throw new Error('Grupo no disponible');
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug ?? '')}/extra-savings/withdrawals`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ groupId: data.groupId, ...withdrawalRequestPayload(form) }),
        });
        const body = await res.json().catch(() => null);
        await refresh();
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo enviar el pedido.'));
    }, [data?.groupId, slug, refresh]);

    const cancelWithdrawal = useCallback(async (id: string) => {
        const res = await fetch(`/api/user/extra-savings/withdrawals/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
        const body = await res.json().catch(() => null);
        await refresh();
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo cancelar.'));
    }, [refresh]);

    return { data, error, refresh, requestWithdrawal, cancelWithdrawal };
}
