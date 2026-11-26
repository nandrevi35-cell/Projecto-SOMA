import { NextRequest, NextResponse } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { withdrawalRequestPayload } from '@/lib/apiPayloads';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// El socio pide retirar ahorro extra. groupId viene del GET de su propio resumen; el backend
// comprueba que pertenece al grupo y toma al socio del JWT.
export async function POST(req: NextRequest) {
    const body = await req.json().catch(() => ({}));
    const groupId = typeof body.groupId === 'string' ? body.groupId : '';
    if (!UUID.test(groupId)) return NextResponse.json({ message: 'Grupo inválido' }, { status: 400 });
    return proxyJsonToBackend(`/extra-savings/mine/group/${groupId}/withdrawals`, 'POST', withdrawalRequestPayload(body));
}
