import { NextRequest, NextResponse } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

/** Sugerencias de préstamo por WhatsApp: encendido y prueba (docs/sugerencias-de-prestamo.md). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/loan-suggestions`, { cache: 'no-store' });
}

// Cuerpo exacto del DTO: { enabled: boolean, test: boolean }.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const body = await request.json().catch(() => ({}));
    if (typeof body.enabled !== 'boolean' || typeof body.test !== 'boolean') {
        return NextResponse.json({ message: 'Indica si se enciende y si es prueba' }, { status: 400 });
    }
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/loan-suggestions`, 'PUT', { enabled: body.enabled, test: body.test });
}
