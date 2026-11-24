import { NextRequest } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';
import { loanRequestPayload } from '@/lib/apiPayloads';

// Solicitudes de préstamo del socio en un grupo. El backend toma al socio del JWT de la
// sesión (nunca de un userId del cliente) y comprueba que pertenece al grupo.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    return proxyToBackend(`/loan-requests/mine/group/${encodeURIComponent(slug)}`);
}

export async function POST(req: NextRequest) {
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend('/loan-requests', 'POST', loanRequestPayload(body));
}
