import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { relationshipsBatchPayload } from '@/lib/apiPayloads';

/** Varios parentescos juntos (asistente «Agregar familiar»): se guardan todos o ninguno. */
export async function POST(request: NextRequest) {
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend('/families/relationships/batch', 'POST', relationshipsBatchPayload(body as { items?: unknown }));
}
