import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

/** Grupo de WhatsApp vinculado al grupo de ahorro: consultar y desvincular. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/whatsapp-chat`, { cache: 'no-store' });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/whatsapp-chat`, { method: 'DELETE' });
}
