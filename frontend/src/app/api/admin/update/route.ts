import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(request: Request) {
    const { id, ...data } = await request.json();
    return proxyJsonToBackend(`/auth/admin/update/${id}`, 'POST', data);
}
