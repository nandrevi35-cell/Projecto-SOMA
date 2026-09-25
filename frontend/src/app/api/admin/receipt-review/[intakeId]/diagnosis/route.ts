import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ intakeId: string }> }) {
    const { intakeId } = await params;
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend(`/receipt-review/${intakeId}/diagnosis`, 'PATCH', body);
}
