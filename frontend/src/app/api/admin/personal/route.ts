import { proxyToBackend } from '@/lib/backendFetch';

export async function GET() {
    return proxyToBackend('/personal-management', { cache: 'no-store' });
}
