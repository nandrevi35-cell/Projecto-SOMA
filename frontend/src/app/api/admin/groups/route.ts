import { NextRequest, NextResponse } from 'next/server';
import { proxyToBackend, proxyJsonToBackend } from '@/lib/backendFetch';

export async function GET() {
    return proxyToBackend('/groups', { cache: 'no-store' });
}

export async function POST(request: NextRequest) {
    const body = await request.json();
    return proxyJsonToBackend('/groups', 'POST', body);
}

export async function DELETE(request: NextRequest) {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    return proxyToBackend(`/groups/${id}`, { method: 'DELETE' });
}
