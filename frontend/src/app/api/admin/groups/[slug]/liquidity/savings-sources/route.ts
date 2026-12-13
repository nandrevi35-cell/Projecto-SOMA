import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

/** Socios que pueden pagar un egreso con su ahorro de cuota y cuánto tiene cada uno. */
export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/liquidity/savings-sources`);
}
