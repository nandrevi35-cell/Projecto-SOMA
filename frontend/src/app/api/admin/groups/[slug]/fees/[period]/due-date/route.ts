import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ slug: string, period: string }> }) {
    const { slug, period } = await params;
    const body = await req.json();

    try {
        const groupRes = await backendFetch(`/groups/${slug}`, { cache: 'no-store' });
        if (!groupRes.ok) throw new Error('Failed to fetch group');
        const group = await groupRes.json();

        const res = await backendFetch(`/charges/group/${group.id}/period/${period}/due-date`, {
            method: 'PATCH',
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
