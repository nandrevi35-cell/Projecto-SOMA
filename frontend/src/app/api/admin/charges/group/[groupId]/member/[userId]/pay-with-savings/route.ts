import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { payWithSavingsPayload } from '@/lib/apiPayloads';

// Pagar cargos de un socio con el ahorro de cuota de una persona del grupo (docs/pagar-con-ahorro.md).
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ groupId: string, userId: string }> }
) {
    const { groupId, userId } = await params;
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend(`/charges/group/${encodeURIComponent(groupId)}/member/${encodeURIComponent(userId)}/pay-with-savings`, 'POST', payWithSavingsPayload(body as Record<string, unknown>));
}
