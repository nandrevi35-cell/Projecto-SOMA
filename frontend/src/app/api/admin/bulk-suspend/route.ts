import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(request: Request) {
    const body = await request.json();
    return proxyJsonToBackend('/auth/admin/bulk-suspend', 'POST', body);
}
