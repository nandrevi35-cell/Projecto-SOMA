import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { adminFeePayoutConfigBody } from '@/lib/apiPayloads';

// Solo se reenvían los campos que declara el DTO (enabled, recipientUserId, since).
export async function PUT(request: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(`/charges/group/${encodeURIComponent(groupId)}/admin-fee-payouts/config`, 'PUT', adminFeePayoutConfigBody(body));
}
