import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    // Fase 8E: el motivo de borrado (body opcional) tiene que llegar al backend --
    // antes este proxy lo descartaba, DELETE también puede llevar body.
    const body = await req.json().catch(() => ({}));
    return proxyToBackend(`/charges/voucher/${id}`, { method: 'DELETE', body: JSON.stringify(body) });
}
