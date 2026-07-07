import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(req: NextRequest, { params }: { params: Promise<{ intakeId: string }> }) {
    const { intakeId } = await params;
    return proxyJsonToBackend(`/receipt-review/${intakeId}/reprocess`, 'POST', {});
}
