import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

// Vista de grupo acotada al miembro: roster saneado (sin cédula/email/teléfono de
// terceros) + config de módulos. La pertenencia y el rol los valida el backend con
// el JWT de sesión (currentUser.sub), no confía en ningún userId del cliente.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    try {
        const res = await backendFetch(`/groups/${slug}/member-view`, { cache: 'no-store' });
        if (!res.ok) {
            return NextResponse.json({ error: 'No autorizado o grupo no encontrado' }, { status: res.status });
        }
        return NextResponse.json(await res.json());
    } catch (error) {
        console.error('Error fetching member group view:', error);
        return NextResponse.json({ error: 'Error fetching group' }, { status: 500 });
    }
}
