import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { extraAccountNamePayload } from '@/lib/apiPayloads';

// Nombre de una cuenta adicional («Cuenta Mateo»); vacío = vuelve a su número.
export async function PATCH(
    request: NextRequest,
    context: { params: Promise<{ slug: string, accountId: string }> }
) {
    const { slug, accountId } = await context.params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/extra-accounts/${encodeURIComponent(accountId)}`, 'PATCH', extraAccountNamePayload(body as { name?: unknown }));
}
