import { proxyToBackend } from '@/lib/backendFetch';

/** Parentescos y familias (panel de Miembros). */
export async function GET() {
    return proxyToBackend('/families');
}
