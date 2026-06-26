import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(request: NextRequest) {
    const body = await request.json();
    return proxyJsonToBackend('/auth/admin/bulk-delete', 'POST', body);
}
