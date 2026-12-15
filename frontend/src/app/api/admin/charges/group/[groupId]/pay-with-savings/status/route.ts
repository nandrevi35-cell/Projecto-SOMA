import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// ¿Se puede «Pagar con ahorro» hoy en este grupo? Solo desde diciembre (docs/pagar-con-ahorro.md).
export async function GET(
    _req: NextRequest,
    { params }: { params: Promise<{ groupId: string }> }
) {
    const { groupId } = await params;
    return proxyToBackend(`/charges/group/${encodeURIComponent(groupId)}/pay-with-savings/status`, { method: 'GET' });
}
