import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Verificación manual del WhatsApp (docs/verificacion-de-whatsapp.md): sin cuerpo.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return proxyToBackend(`/auth/admin/verify-whatsapp/${encodeURIComponent(id)}`, { method: 'POST' });
}
