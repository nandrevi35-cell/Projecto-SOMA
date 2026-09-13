import { proxyToBackend } from '@/lib/backendFetch';

export async function POST(_request: Request, { params }: { params: Promise<{ userId: string; groupId: string }> }) {
    const { userId, groupId } = await params;
    return proxyToBackend(`/personal-management/${userId}/groups/${groupId}/unlink`, { method: 'POST' });
}
