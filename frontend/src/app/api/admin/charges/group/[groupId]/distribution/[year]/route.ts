import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(req: NextRequest, context: { params: Promise<{ groupId: string; year: string }> }) {
    const { groupId, year } = await context.params;
    return proxyToBackend(`/charges/group/${groupId}/distribution/${year}`);
}
