import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ loanId: string }> }) {
    const { loanId } = await params;
    return proxyToBackend(`/capital/loans/${encodeURIComponent(loanId)}/fundings`);
}
