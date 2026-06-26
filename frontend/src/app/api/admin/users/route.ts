import { proxyToBackend } from '@/lib/backendFetch';

export async function GET() {
    return proxyToBackend('/auth/admin/users', { cache: 'no-store' });
}
