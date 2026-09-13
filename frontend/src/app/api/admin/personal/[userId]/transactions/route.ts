import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
    const { userId } = await params;
    return proxyJsonToBackend(`/personal-management/${userId}/transactions`, 'POST', await request.json());
}
