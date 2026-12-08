import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

/** Camino al 65 %: cada socio frente a su meta y la caja proyectada (docs/sugerencias-de-prestamo.md). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/loan-suggestions/group/${encodeURIComponent(slug)}`, { cache: 'no-store' });
}
