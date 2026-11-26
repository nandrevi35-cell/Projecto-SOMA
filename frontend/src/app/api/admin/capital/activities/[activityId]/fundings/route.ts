import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ activityId: string }> }) {
    const { activityId } = await params;
    return proxyToBackend(`/capital/activities/${encodeURIComponent(activityId)}/fundings`);
}
