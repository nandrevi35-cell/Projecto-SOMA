import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

// Disparo manual puntual: notifica por WhatsApp el plan de pago de los préstamos
// otorgados este mes que aún no fueron avisados. Body opcional: { groupId }.
export async function POST(req: NextRequest) {
    const body = await req.json().catch(() => ({}));
    return proxyJsonToBackend('/loans/notify-plan/this-month', 'POST', body);
}
