import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');

    if (!userId) {
        return NextResponse.json({ error: 'userId es requerido' }, { status: 400 });
    }

    try {
        // 1. Get group ID from slug
        const groupRes = await fetch(`${BACKEND_URL}/groups/${slug}`, { cache: 'no-store' });
        if (!groupRes.ok) return NextResponse.json({ error: 'Grupo no encontrado' }, { status: 404 });
        const group = await groupRes.json();

        // 2. Get fees for this user in this group
        const res = await fetch(`${BACKEND_URL}/charges/user/${userId}/group/${group.id}`, { cache: 'no-store' });

        if (!res.ok) {
            return NextResponse.json({ fees: [] });
        }

        const data = await res.json();
        return NextResponse.json({
            fees: data,
            groupConfig: group.modules_config || {}
        });

    } catch (error) {
        console.error('Error fetching user group fees:', error);
        return NextResponse.json({ error: 'Error fetching fees' }, { status: 500 });
    }
}
