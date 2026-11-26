import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return proxyToBackend(`/extra-savings/mine/withdrawals/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}
