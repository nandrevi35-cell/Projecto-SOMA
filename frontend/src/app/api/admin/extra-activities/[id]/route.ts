import { NextRequest } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const body = await req.json();
    return proxyJsonToBackend(`/extra-activities/${id}`, 'PATCH', body);
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return proxyToBackend(`/extra-activities/${id}`, { method: 'DELETE' });
}
