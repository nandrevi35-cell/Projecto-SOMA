import { NextRequest } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

export async function GET(req: NextRequest, context: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await context.params;
    const year = req.nextUrl.searchParams.get('year');
    return proxyToBackend(`/charges/group/${groupId}/interest-adjustments${year ? `?year=${encodeURIComponent(year)}` : ''}`, { cache: 'no-store' });
}

export async function POST(req: NextRequest, context: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await context.params;
    return proxyJsonToBackend(`/charges/group/${groupId}/interest-adjustments`, 'POST', await req.json());
}
