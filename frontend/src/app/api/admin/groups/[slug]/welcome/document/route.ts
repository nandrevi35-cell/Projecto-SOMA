import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

type Params = { params: Promise<{ slug: string }> };

/** El PDF del ciclo (ficha y reglamento) que sale con la bienvenida: ver, subir y quitar. */
export async function GET(_request: NextRequest, { params }: Params) {
    const { slug } = await params;
    const response = await backendFetch(`/groups/${encodeURIComponent(slug)}/welcome/document`);
    return new Response(response.body, {
        status: response.status,
        headers: {
            'Content-Type': response.headers.get('Content-Type') || 'application/octet-stream',
            'Content-Disposition': response.headers.get('Content-Disposition') || 'inline',
            'Cache-Control': 'private, no-store',
        },
    });
}

// Cuerpo exacto del DTO: { fileName, contentBase64 }.
export async function PUT(request: NextRequest, { params }: Params) {
    const { slug } = await params;
    const body = await request.json().catch(() => ({}));
    if (typeof body.fileName !== 'string' || typeof body.contentBase64 !== 'string') {
        return NextResponse.json({ message: 'Elige un PDF' }, { status: 400 });
    }
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/welcome/document`, 'PUT', {
        fileName: body.fileName, contentBase64: body.contentBase64,
    });
}

export async function DELETE(_request: NextRequest, { params }: Params) {
    const { slug } = await params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/welcome/document`, { method: 'DELETE' });
}
