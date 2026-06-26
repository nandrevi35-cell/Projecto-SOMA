import { NextRequest } from 'next/server';
import { proxyToBackend, proxyJsonToBackend } from '@/lib/backendFetch';

export async function DELETE(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const { id } = await context.params;
    return proxyToBackend(`/groups/liquidity/movements/${id}`, { method: 'DELETE' });
}

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    const { id } = await context.params;
    const body = await request.json();
    return proxyJsonToBackend(`/groups/liquidity/movements/${id}/pay`, 'POST', body);
}
