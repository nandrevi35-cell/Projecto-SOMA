import { NextRequest, NextResponse } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';
import { memberChargeItemsPayload } from '@/lib/memberChargeTemplate';

type Params = { params: Promise<{ slug: string; userId: string }> };

/** Cuotas que tienen los demás socios, para copiarlas a uno que entra tarde. */
export async function GET(_request: NextRequest, { params }: Params) {
    const { slug, userId } = await params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}/charges`, { cache: 'no-store' });
}

// Cuerpo exacto del DTO: { items: [{ type, period }] }.
export async function POST(request: NextRequest, { params }: Params) {
    const { slug, userId } = await params;
    const body = await request.json().catch(() => ({}));
    const items = memberChargeItemsPayload(body?.items);
    if (!items.length) return NextResponse.json({ message: 'Elige al menos una cuota' }, { status: 400 });
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}/charges`, 'POST', { items });
}
