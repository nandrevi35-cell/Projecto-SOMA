import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function DELETE(
    request: NextRequest,
    context: { params: Promise<{ slug: string; userId: string }> }
) {
    const { slug, userId } = await context.params;
    // page.tsx llama con group.id (no el slug), por eso "slug" aquí ya es el UUID que el backend espera.
    return proxyToBackend(`/groups/${slug}/members/${userId}`, { method: 'DELETE' });
}
