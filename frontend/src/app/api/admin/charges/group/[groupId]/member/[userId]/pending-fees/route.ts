import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ groupId: string, userId: string }> }
) {
    const { groupId, userId } = await params;
    return proxyToBackend(`/charges/group/${groupId}/member/${userId}/pending-fees`, { method: 'DELETE' });
}
