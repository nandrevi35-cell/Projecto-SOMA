import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return proxyToBackend(`/loans/${id}`, { method: 'DELETE' });
}
