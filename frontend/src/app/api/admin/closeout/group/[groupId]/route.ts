import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(_req: Request, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyToBackend(`/charges/closeout/group/${groupId}`, { cache: 'no-store' });
}
