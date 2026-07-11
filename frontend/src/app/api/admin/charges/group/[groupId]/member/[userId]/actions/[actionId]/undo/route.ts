import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ groupId: string, userId: string, actionId: string }> }
) {
    const { groupId, userId, actionId } = await params;
    return proxyJsonToBackend(`/charges/group/${groupId}/member/${userId}/actions/${actionId}/undo`, 'POST', {});
}
