import { proxyToBackend } from '@/lib/backendFetch';

export async function POST(request: Request) {
    const { id } = await request.json();
    return proxyToBackend(`/auth/admin/suspend/${id}`, { method: 'POST' });
}
