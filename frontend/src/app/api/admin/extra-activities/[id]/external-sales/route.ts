import { NextRequest } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';
import { externalSalePayload } from '@/lib/apiPayloads';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return proxyToBackend(`/extra-activities/${encodeURIComponent(id)}/external-sales`);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend(`/extra-activities/${encodeURIComponent(id)}/external-sales`, 'POST', externalSalePayload(body));
}
