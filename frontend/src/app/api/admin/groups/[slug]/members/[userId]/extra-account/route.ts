import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { extraAccountNamePayload } from '@/lib/apiPayloads';

// Cuenta adicional del socio: una cuenta más sin un segundo registro (docs/cuenta-adicional.md).
export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string, userId: string }> }
) {
    const { slug, userId } = await context.params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}/extra-account`, 'POST', extraAccountNamePayload(body as { name?: unknown }));
}
