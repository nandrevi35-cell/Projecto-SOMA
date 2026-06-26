import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    return proxyJsonToBackend(`/groups/${slug}/notifications/automation/run`, 'POST', {});
}
