import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ groupId: string }> }
) {
    const { groupId } = await params;
    const period = req.nextUrl.searchParams.get('period');
    const qs = period ? `?period=${encodeURIComponent(period)}` : '';

    return proxyToBackend(`/charges/group/${groupId}/vouchers${qs}`, { cache: 'no-store' });
}
