import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

/** Deshace un abono hecho con el ahorro de un socio. */
export async function DELETE(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const { id } = await context.params;
    return proxyToBackend(`/groups/liquidity/savings-payments/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
