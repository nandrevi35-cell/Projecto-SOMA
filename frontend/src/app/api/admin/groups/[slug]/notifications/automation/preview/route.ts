import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    const body = await request.json().catch(() => ({}));
    return proxyJsonToBackend(`/groups/${slug}/notifications/automation/preview`, 'POST', body);
}
