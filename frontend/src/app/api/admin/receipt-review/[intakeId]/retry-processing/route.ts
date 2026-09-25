import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(_req: Request, { params }: { params: Promise<{ intakeId: string }> }) {
    const { intakeId } = await params;
    return proxyJsonToBackend(`/receipt-review/${intakeId}/retry-processing`, 'POST', {});
}
