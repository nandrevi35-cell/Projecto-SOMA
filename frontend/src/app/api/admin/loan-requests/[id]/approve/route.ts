import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

// El cuerpo ya llega armado con loanRequestApprovalPayload; aquí solo se reenvían esos campos.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const approval: Record<string, unknown> = {};
    if (body.amount !== undefined) approval.amount = Number(body.amount);
    if (body.termMonths !== undefined) approval.termMonths = Number(body.termMonths);
    if (typeof body.note === 'string' && body.note.trim()) approval.note = body.note.trim();
    return proxyJsonToBackend(`/loan-requests/${encodeURIComponent(id)}/approve`, 'POST', approval);
}
