import { proxyToBackend } from '@/lib/backendFetch';

export async function POST(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
    const { userId } = await params;
    return proxyToBackend(`/personal-management/${userId}/interest/run`, { method: 'POST' });
}
