import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(
    _request: Request,
    context: { params: Promise<{ slug: string }> },
) {
    const { slug } = await context.params;
    return proxyToBackend(`/groups/${slug}/notifications/catalog-preview`, { cache: 'no-store' });
}
