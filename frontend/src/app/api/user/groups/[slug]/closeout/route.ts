import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// El cierre del año del socio (solo después de aprobarlo). El backend lo identifica por el JWT.
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    // `cuenta`: el dueño mirando su cuenta adicional; el backend comprueba que es suya.
    const account = req.nextUrl.searchParams.get('cuenta');
    return proxyToBackend(`/charges/closeout/mine/group/${encodeURIComponent(slug)}${account ? `?cuenta=${encodeURIComponent(account)}` : ''}`);
}
