import { NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ slug: string; period: string }> }
) {
    const { slug, period } = await params;
    const body = await request.json();

    try {
        // Normalize date to End of Day to avoid timezone shifting to previous day
        if (body.due_date && !body.due_date.includes('T')) {
            body.due_date = `${body.due_date}T23:59:59.999`;
        }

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

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ slug: string; period: string }> }
) {
    const { slug, period } = await params;

    try {
        const groupRes = await backendFetch(`/groups/${slug}`);
        if (!groupRes.ok) throw new Error('Group not found');
        const group = await groupRes.json();
        const groupId = group.id;

        const types = new URL(request.url).searchParams.get('types');
        const query = types ? `?types=${encodeURIComponent(types)}` : '';
        const response = await backendFetch(`/charges/group/${groupId}/period/${period}${query}`, {
            method: 'DELETE',
        });

        if (!response.ok) {
            throw new Error('Failed to delete charges');
        }

        const data = await response.json();
        return NextResponse.json(data);
    } catch (error) {
        console.error('Error deleting charges:', error);
        return NextResponse.json(
            { error: 'Internal Server Error' },
            { status: 500 }
        );
    }
}
