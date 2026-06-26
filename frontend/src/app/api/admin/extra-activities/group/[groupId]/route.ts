import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    return proxyToBackend(`/extra-activities/group/${groupId}`);
}
