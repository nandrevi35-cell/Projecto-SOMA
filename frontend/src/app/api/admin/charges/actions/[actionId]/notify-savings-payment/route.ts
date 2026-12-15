import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

// Avisos por WhatsApp de un pago con ahorro ya hecho (sin duplicar; docs/pagar-con-ahorro.md).
export async function POST(
    _req: NextRequest,
    { params }: { params: Promise<{ actionId: string }> }
) {
    const { actionId } = await params;
    return proxyJsonToBackend(`/charges/actions/${encodeURIComponent(actionId)}/notify-savings-payment`, 'POST', {});
}
