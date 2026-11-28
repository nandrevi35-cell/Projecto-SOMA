import { NextRequest, NextResponse } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

// Activa o apaga las bolsas de capital del grupo (solo antes de su primer movimiento).
// Cuerpo exacto del DTO: { enabled: boolean }.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const body = await request.json().catch(() => ({}));
    if (typeof body.enabled !== 'boolean') return NextResponse.json({ message: 'Indica si se activan o no' }, { status: 400 });
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/capital-books`, 'PUT', { enabled: body.enabled });
}
