import { NextRequest, NextResponse } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

/** Mensajes al chat del grupo de WhatsApp: estado y encendido (docs/mensajes-al-grupo.md). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/group-chat-messages`, { cache: 'no-store' });
}

// Cuerpo exacto del DTO: { enabled: boolean, test: boolean }.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const body = await request.json().catch(() => ({}));
    if (typeof body.enabled !== 'boolean' || typeof body.test !== 'boolean') {
        return NextResponse.json({ message: 'Indica si se enciende y si es prueba' }, { status: 400 });
    }
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/group-chat-messages`, 'PUT', { enabled: body.enabled, test: body.test });
}
