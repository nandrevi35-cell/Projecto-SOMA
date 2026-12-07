import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

// Liquida ya la gestión vencida (lo mismo que el corte automático del día siguiente al vencimiento).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyJsonToBackend(`/charges/group/${encodeURIComponent(groupId)}/admin-fee-payouts/run`, 'POST', {});
}
