import { proxyToBackend } from '@/lib/backendFetch';

/** Canal de administración por WhatsApp (docs/canal-de-administracion.md). */
export async function GET() {
    return proxyToBackend('/admin-channel', { cache: 'no-store' });
}

export async function DELETE() {
    return proxyToBackend('/admin-channel', { method: 'DELETE' });
}
