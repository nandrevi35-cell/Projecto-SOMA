import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { guarantorChargePayload } from '@/lib/apiPayloads';

/** Cobro al aval: vista previa (preview: true) o cobro real. */
export async function POST(request: NextRequest, context: { params: Promise<{ slug: string; userId: string }> }) {
    const { slug, userId } = await context.params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}/guarantor-charge`, 'POST', guarantorChargePayload(body as { preview?: unknown }));
}
