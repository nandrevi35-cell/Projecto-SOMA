import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string, userId: string }> }
) {
    const { slug, userId } = await context.params;
    const body = await request.json();
    return proxyJsonToBackend(`/groups/${slug}/members/${userId}/notification-mode`, 'POST', body);
}
