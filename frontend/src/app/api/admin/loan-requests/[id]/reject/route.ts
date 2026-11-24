import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { loanRequestRejectionPayload } from '@/lib/apiPayloads';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend(`/loan-requests/${encodeURIComponent(id)}/reject`, 'POST', loanRequestRejectionPayload({ reason: String(body.reason ?? '') }));
}
