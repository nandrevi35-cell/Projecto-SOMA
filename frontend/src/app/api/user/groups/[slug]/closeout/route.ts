import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// El cierre del año del socio (solo después de aprobarlo). El backend lo identifica por el JWT.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/charges/closeout/mine/group/${encodeURIComponent(slug)}`);
}
