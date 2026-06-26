import { NextRequest } from 'next/server';
import { proxyToBackend, proxyJsonToBackend } from '@/lib/backendFetch';

export async function GET(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    return proxyToBackend(`/groups/${slug}/notifications/automation`, { cache: 'no-store' });
}

export async function PUT(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    const body = await request.json();
    return proxyJsonToBackend(`/groups/${slug}/notifications/automation`, 'PUT', body);
}
