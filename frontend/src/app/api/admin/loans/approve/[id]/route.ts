import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return proxyJsonToBackend(`/loans/${id}/status`, 'PUT', { status: 'approved' });
}
