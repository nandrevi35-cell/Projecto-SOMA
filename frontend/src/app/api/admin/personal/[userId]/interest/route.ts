import { NextRequest } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

export async function GET(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
    const { userId } = await params;
    return proxyToBackend(`/personal-management/${userId}/interest`, { cache: 'no-store' });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
    const { userId } = await params;
    return proxyJsonToBackend(`/personal-management/${userId}/interest`, 'PUT', await request.json());
}
