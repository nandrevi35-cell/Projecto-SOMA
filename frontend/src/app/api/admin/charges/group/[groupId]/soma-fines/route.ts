import { NextRequest } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

// Multas al Fondo SOMA (docs/multas-al-fondo-soma.md).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyToBackend(`/charges/group/${encodeURIComponent(groupId)}/soma-fines`);
}

// Solo se reenvía el campo que declara el DTO.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    const body = await request.json().catch(() => ({})) as { enabled?: unknown };
    return proxyJsonToBackend(`/charges/group/${encodeURIComponent(groupId)}/soma-fines`, 'PUT', { enabled: body?.enabled === true });
}
