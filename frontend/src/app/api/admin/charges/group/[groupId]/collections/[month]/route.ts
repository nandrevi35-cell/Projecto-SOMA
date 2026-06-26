import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(req: NextRequest, context: { params: Promise<{ groupId: string; month: string }> }) {
    const { groupId, month } = await context.params;
    return proxyToBackend(`/charges/group/${groupId}/collections/${month}`);
}
