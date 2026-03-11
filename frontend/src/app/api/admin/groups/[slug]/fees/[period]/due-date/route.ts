import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ slug: string, period: string }> }) {
    const { slug, period } = await params;
    const body = await req.json();

    try {
        // 1. Get group ID
        const groupRes = await fetch(`${BACKEND_URL}/groups/${slug}`, { cache: 'no-store' });
        if (!groupRes.ok) throw new Error('Failed to fetch group');
        const group = await groupRes.json();

        // 2. Proxy request to backend
        const res = await fetch(`${BACKEND_URL}/charges/group/${group.id}/period/${period}/due-date`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        if (!res.ok) {
            const error = await res.json();
            return NextResponse.json(error, { status: res.status });
        }

        const data = await res.json();
        return NextResponse.json(data);

    } catch (error: any) {
        console.error('Error proxying due date update:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
