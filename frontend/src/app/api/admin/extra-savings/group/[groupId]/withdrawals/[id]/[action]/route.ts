import { NextRequest, NextResponse } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { withdrawalActionPayload, type WithdrawalAction } from '@/lib/apiPayloads';

const ACTIONS: WithdrawalAction[] = ['approve', 'reject', 'deliver', 'cancel'];

// Aprobar, rechazar, entregar o cerrar un retiro de ahorro extra. Cada acción manda solo los
// campos que declara su DTO (withdrawalActionPayload).
export async function POST(req: NextRequest, { params }: { params: Promise<{ groupId: string; id: string; action: string }> }) {
    const { groupId, id, action } = await params;
    if (!ACTIONS.includes(action as WithdrawalAction)) return NextResponse.json({ message: 'Acción inválida' }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend(
        `/extra-savings/group/${encodeURIComponent(groupId)}/withdrawals/${encodeURIComponent(id)}/${action}`,
        'POST',
        withdrawalActionPayload(action as WithdrawalAction, body),
    );
}
