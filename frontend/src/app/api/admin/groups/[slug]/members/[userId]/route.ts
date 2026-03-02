import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';

export async function DELETE(
    request: NextRequest,
    context: { params: Promise<{ slug: string; userId: string }> }
) {
    try {
        const { slug, userId } = await context.params;

        // Note: Backend endpoint is DELETE /groups/:id/members/:userId
        // If 'slug' is actually an ID (because frontend might pass ID for this call if group.id is used), it works.
        // If frontend passes slug, backend 'removeMember' expects (groupId, userId). 
        // We should check page.tsx: fetch(`/api/admin/groups/${group.id}/members/...`)
        // page.tsx uses group.id! So 'slug' param here will receive the ID.
        // So we pass 'slug' (which is the ID) to the backend.

        const res = await fetch(`${BACKEND_URL}/groups/${slug}/members/${userId}`, {
            method: 'DELETE',
        });

        if (!res.ok) {
            return NextResponse.json(
                { error: 'Failed to remove member' },
                { status: res.status }
            );
        }

        const data = await res.json();
        return NextResponse.json(data, { status: 200 });
    } catch (error) {
        console.error('API DELETE Member Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
