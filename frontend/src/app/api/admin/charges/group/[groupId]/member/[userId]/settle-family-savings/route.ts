import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ groupId: string, userId: string }> }
) {
    const { groupId, userId } = await params;
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend(`/charges/group/${groupId}/member/${userId}/settle-family-savings`, 'POST', body);
}
