import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

// La creación de cuotas va por «Crear valores del año» (`cycle-charges/route.ts`).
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
