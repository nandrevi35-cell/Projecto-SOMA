import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
    const { id } = await context.params;
    return proxyToBackend(`/families/relationships/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
