import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

// Cuenta adicional del socio: una cuenta más sin un segundo registro (docs/cuenta-adicional.md).
export async function POST(
    _request: NextRequest,
    context: { params: Promise<{ slug: string, userId: string }> }
) {
    const { slug, userId } = await context.params;
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}/extra-account`, 'POST', {});
}
