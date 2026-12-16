import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// «Restablecer contraseña»: vuelve a ser la cédula (docs/activacion-de-cuentas.md). Sin cuerpo.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return proxyToBackend(`/auth/admin/reset-password/${encodeURIComponent(id)}`, { method: 'POST' });
}
