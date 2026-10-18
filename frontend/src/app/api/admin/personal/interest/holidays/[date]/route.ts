import { proxyToBackend } from '@/lib/backendFetch';

export async function DELETE(_request: Request, { params }: { params: Promise<{ date: string }> }) {
    const { date } = await params;
    return proxyToBackend(`/personal-management/interest/holidays/${encodeURIComponent(date)}`, { method: 'DELETE' });
}
