import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

/** Pago sobre el total de varios egresos de una persona (Detalle de Capital). */
export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    const body = await request.json();
    return proxyJsonToBackend(`/groups/${slug}/liquidity/movements/pay-many`, 'POST', body);
}
