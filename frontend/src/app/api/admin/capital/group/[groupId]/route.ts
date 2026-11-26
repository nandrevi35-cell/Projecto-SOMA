import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Bolsas de capital del grupo + Fondo SOMA (docs/ahorro-extra.md). Solo administración.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyToBackend(`/capital/group/${encodeURIComponent(groupId)}`);
}
