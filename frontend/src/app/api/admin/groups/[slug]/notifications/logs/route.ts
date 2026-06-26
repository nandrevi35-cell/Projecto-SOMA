import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period');
    const category = searchParams.get('category');

    const query = new URLSearchParams();
    if (period) query.set('period', period);
    if (category) query.set('category', category);
    const queryString = query.toString() ? `?${query.toString()}` : '';

    return proxyToBackend(`/groups/${slug}/notifications/logs${queryString}`, { cache: 'no-store' });
}
