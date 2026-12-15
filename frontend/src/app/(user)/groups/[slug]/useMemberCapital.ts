import { accountQuery } from '@/lib/memberAccount';
import { useCallback } from 'react';
import { useCachedResource } from '@/lib/memoryCache';
import { apiErrorMessage, withdrawalRequestPayload } from '@/lib/apiPayloads';
import type { MemberCapital } from '@/lib/capitalBooks';

// Bolsas, depósitos y retiros de ahorro extra del socio (grupos 2027+). El backend lo identifica
// por el JWT de la sesión; aquí no se manda ningún userId.
export function useMemberCapital(slug: string | undefined, account: string | null = null) {
    const resource = useCachedResource<MemberCapital>(slug ? `capital:${slug}:${account ?? ''}` : null, async () => {
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug ?? '')}/extra-savings${accountQuery(account)}`, { cache: 'no-store' });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No pudimos cargar tu capital.'));
        return body as MemberCapital;
    });
    const data = resource.data ?? null;
    const groupId = resource.data?.groupId;
    const { error, refresh } = resource;

    const requestWithdrawal = useCallback(async (form: { amount: number; reason: string }) => {
        if (!groupId) throw new Error('Grupo no disponible');
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug ?? '')}/extra-savings/withdrawals`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ groupId, ...withdrawalRequestPayload(form) }),
        });
        const body = await res.json().catch(() => null);
        await refresh();
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo enviar el pedido.'));
    }, [groupId, slug, refresh]);

    const cancelWithdrawal = useCallback(async (id: string) => {
        const res = await fetch(`/api/user/extra-savings/withdrawals/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
        const body = await res.json().catch(() => null);
        await refresh();
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo cancelar.'));
    }, [refresh]);

    return { data, error, refresh, requestWithdrawal, cancelWithdrawal };
}
