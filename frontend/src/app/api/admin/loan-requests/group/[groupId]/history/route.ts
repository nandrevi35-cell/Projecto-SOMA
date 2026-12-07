import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

/** Historial completo de solicitudes de préstamo del grupo (docs/solicitudes-de-prestamo.md). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyToBackend(`/loan-requests/group/${encodeURIComponent(groupId)}/history`);
}
