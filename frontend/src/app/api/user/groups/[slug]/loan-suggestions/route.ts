import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Cuánto le falta al socio para el umbral del cierre y qué préstamo lo cubre
// (docs/sugerencias-de-prestamo.md). El backend toma al socio del JWT: solo sus números.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/loan-suggestions/mine/group/${encodeURIComponent(slug)}`, { cache: 'no-store' });
}
