import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; saleId: string }> }) {
    const { id, saleId } = await params;
    const body = await req.json().catch(() => ({}));
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    return proxyJsonToBackend(`/extra-activities/${encodeURIComponent(id)}/external-sales/${encodeURIComponent(saleId)}/reverse`, 'POST', { reason });
}
