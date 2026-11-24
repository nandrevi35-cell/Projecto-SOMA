import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// El backend solo cancela si la solicitud es del socio de la sesión y sigue pendiente.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return proxyToBackend(`/loan-requests/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}
