import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(request: Request, { params }: { params: Promise<{ userId: string }> }) {
    const { userId } = await params;
    const month = new URL(request.url).searchParams.get('month');
    return proxyToBackend(`/personal-management/${userId}${month ? `?month=${encodeURIComponent(month)}` : ''}`, { cache: 'no-store' });
}
