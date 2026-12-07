import { proxyToBackend } from '@/lib/backendFetch';

/** Mensaje de prueba al canal de administración. */
export async function POST() {
    return proxyToBackend('/admin-channel/test', { method: 'POST' });
}
