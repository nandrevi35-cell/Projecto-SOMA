import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(req: NextRequest) {
    const groupId = req.nextUrl.searchParams.get('groupId');
    const userId = req.nextUrl.searchParams.get('userId');
    if (!groupId || !userId) {
        return Response.json({ error: 'Faltan groupId/userId' }, { status: 400 });
    }
    return proxyToBackend(`/receipt-review/pending-for-member/${groupId}/${userId}`, { cache: 'no-store' });
}
