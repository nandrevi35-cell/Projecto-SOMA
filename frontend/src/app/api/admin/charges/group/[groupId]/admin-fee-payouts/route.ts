import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Pago de la gestión al administrador: configuración y liquidaciones (docs/pago-de-gestion.md).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyToBackend(`/charges/group/${encodeURIComponent(groupId)}/admin-fee-payouts`);
}
