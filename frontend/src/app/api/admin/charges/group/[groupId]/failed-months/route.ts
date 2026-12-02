import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Meses fallados de todos los socios del grupo (docs/meses-fallados.md).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyToBackend(`/charges/group/${encodeURIComponent(groupId)}/failed-months`);
}
