import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { voluntarySavingsPayload } from '@/lib/apiPayloads';

// Ahorro voluntario de diciembre (docs/ahorro-voluntario-diciembre.md): cubre lo que el socio
// debe y guarda lo que sobra como su ahorro de diciembre.
export async function POST(req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend(`/charges/group/${encodeURIComponent(groupId)}/voluntary-savings`, 'POST', voluntarySavingsPayload(body));
}
