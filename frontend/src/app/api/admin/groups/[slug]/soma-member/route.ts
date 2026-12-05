import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { somaMemberPayload } from '@/lib/apiPayloads';

/** SOMA como socio ahorrador: lo agrega al grupo o cambia su responsable. */
export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(`/groups/${slug}/soma-member`, 'POST', somaMemberPayload(body as { responsibleId?: unknown }));
}
