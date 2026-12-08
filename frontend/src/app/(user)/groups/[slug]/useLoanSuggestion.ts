import { useCachedResource } from '@/lib/memoryCache';
import { apiErrorMessage } from '@/lib/apiPayloads';
import type { MemberGoalView } from '@/lib/loanSuggestions';

// Cuánto le falta al socio para el umbral del cierre (docs/sugerencias-de-prestamo.md). Inicio
// y Préstamo comparten la consulta (caché en memoria).
export function useLoanSuggestion(slug: string | undefined) {
    return useCachedResource<MemberGoalView>(slug ? `loan-suggestion:${slug}` : null, async () => {
        const res = await fetch(`/api/user/groups/${encodeURIComponent(slug ?? '')}/loan-suggestions`, { cache: 'no-store' });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(apiErrorMessage(body, 'No pudimos calcular tu interés de diciembre.'));
        return body as MemberGoalView;
    });
}
