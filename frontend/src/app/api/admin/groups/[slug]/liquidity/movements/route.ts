import { NextRequest, NextResponse } from 'next/server';
import { proxyToBackend, proxyJsonToBackend } from '@/lib/backendFetch';

export async function GET(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period');
    const query = period ? `?period=${period}` : '';

    return proxyToBackend(`/groups/${slug}/liquidity/movements${query}`, { cache: 'no-store' });
}

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string }> }
) {
    const { slug } = await context.params;
    const body = await request.json();
    return proxyJsonToBackend(`/groups/${slug}/liquidity/movements`, 'POST', body);
}
