import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { liquiditySavingsPaymentPayload } from '@/lib/apiPayloads';

/** Paga egresos de una persona con el ahorro de cuota de un socio (Detalle de Capital). */
export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    const body: unknown = await request.json().catch(() => ({}));
    return proxyJsonToBackend(
        `/groups/${encodeURIComponent(slug)}/liquidity/movements/pay-with-savings`,
        'POST',
        liquiditySavingsPaymentPayload((body ?? {}) as Record<string, unknown>),
    );
}
