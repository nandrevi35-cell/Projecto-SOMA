import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { relationshipPayload } from '@/lib/apiPayloads';

/** Guarda (o corrige) el parentesco entre dos personas. */
export async function POST(request: NextRequest) {
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend('/families/relationships', 'POST', relationshipPayload(body as Record<string, unknown>));
}
