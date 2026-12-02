import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Meses fallados del propio socio. El backend lo identifica por el JWT.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/charges/failed-months/mine/group/${encodeURIComponent(slug)}`);
}
