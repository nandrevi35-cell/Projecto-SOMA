import { NextRequest } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';
import { extraSavingsSettingsPayload } from '@/lib/apiPayloads';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyToBackend(`/extra-savings/group/${encodeURIComponent(groupId)}/settings`);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend(`/extra-savings/group/${encodeURIComponent(groupId)}/settings`, 'POST', extraSavingsSettingsPayload(body));
}
