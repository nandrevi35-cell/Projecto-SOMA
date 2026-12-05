import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { guarantorPayload } from '@/lib/apiPayloads';

/** Asigna o quita el aval de un socio. */
export async function POST(request: NextRequest, context: { params: Promise<{ slug: string; userId: string }> }) {
    const { slug, userId } = await context.params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}/guarantor`, 'POST', guarantorPayload(body as { guarantorId?: unknown }));
}
