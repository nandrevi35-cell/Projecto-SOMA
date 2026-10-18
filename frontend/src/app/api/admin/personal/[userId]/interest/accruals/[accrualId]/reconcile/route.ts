import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(request: NextRequest, { params }: { params: Promise<{ userId: string; accrualId: string }> }) {
    const { userId, accrualId } = await params;
    return proxyJsonToBackend(`/personal-management/${userId}/interest/accruals/${accrualId}/reconcile`, 'POST', await request.json());
}
