import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

// Revierte una liquidación de gestión. Solo se reenvía el motivo.
export async function POST(request: NextRequest, { params }: { params: Promise<{ groupId: string; payoutId: string }> }) {
    const { groupId, payoutId } = await params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(
        `/charges/group/${encodeURIComponent(groupId)}/admin-fee-payouts/${encodeURIComponent(payoutId)}/reverse`,
        'POST',
        { reason: String(body?.reason ?? '') },
    );
}
