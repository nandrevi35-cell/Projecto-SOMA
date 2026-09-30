import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    try {
        const { memberIds, months } = await req.json();
        const res = await backendFetch(`/groups/${slug}/configured-fees`, {
            method: 'POST', body: JSON.stringify({ memberIds, months }),
        });
        return NextResponse.json(await res.json(), { status: res.status });
    } catch {
        return NextResponse.json({ error: 'No se pudieron generar las cuotas' }, { status: 500 });
    }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;

    try {
        // Get group ID from slug
        const groupRes = await backendFetch(`/groups/${slug}`, { cache: 'no-store' });
        if (!groupRes.ok) return NextResponse.json({ error: 'Grupo no encontrado' }, { status: 404 });
        const group = await groupRes.json();

        // Get fees for this group
        const res = await backendFetch(`/charges/group/${group.id}`, { cache: 'no-store' });

        if (!res.ok) {
            return NextResponse.json({ fees: [] });
        }

        const data = await res.json();
        return NextResponse.json({ fees: data });

    } catch (error) {
        console.error('Error fetching fees:', error);
        return NextResponse.json({ error: 'Error fetching fees' }, { status: 500 });
    }
}
