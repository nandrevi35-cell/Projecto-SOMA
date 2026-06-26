import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    return proxyToBackend(`/groups/${slug}/notifications/queue-size`, { cache: 'no-store' });
}
