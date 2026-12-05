import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

/** Avisos y avales del grupo, con sugerencias por parentesco. */
export async function GET(_request: NextRequest, context: { params: Promise<{ slug: string }> }) {
    const { slug } = await context.params;
    return proxyToBackend(`/groups/${encodeURIComponent(slug)}/responsibilities`);
}
