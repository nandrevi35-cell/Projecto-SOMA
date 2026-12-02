import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

// Cuántos meses fallados llevan a "para suspender" (0 = sin control). Solo se reenvía `limit`.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(`/charges/group/${encodeURIComponent(groupId)}/failed-months/limit`, 'PUT', { limit: Number(body?.limit) });
}
