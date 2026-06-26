import { proxyToBackend } from '@/lib/backendFetch';

export async function GET() {
    return proxyToBackend('/auth/admin/pending', { cache: 'no-store' });
}
