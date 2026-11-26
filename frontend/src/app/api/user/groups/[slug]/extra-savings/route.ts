import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Bolsas, depósitos y retiros del socio. El backend lo identifica por el JWT de la sesión.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/extra-savings/mine/group/${encodeURIComponent(slug)}`);
}
