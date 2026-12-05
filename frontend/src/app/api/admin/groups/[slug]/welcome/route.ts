import { NextRequest, NextResponse } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

/** Bienvenida al ciclo por WhatsApp: estado y encendido (docs/arranque-ciclo-2027.md). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/welcome`, { cache: 'no-store' });
}

// Cuerpo exacto del DTO: { enabled: boolean }.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const body = await request.json().catch(() => ({}));
    if (typeof body.enabled !== 'boolean') return NextResponse.json({ message: 'Indica si se enciende o no' }, { status: 400 });
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/welcome`, 'PUT', { enabled: body.enabled });
}
