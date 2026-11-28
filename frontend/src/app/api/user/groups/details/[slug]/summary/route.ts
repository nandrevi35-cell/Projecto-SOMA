import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

// Datos consolidados del miembro para el panel "Resumen" y "Mis Préstamos":
// cargos (todos los tipos), préstamos propios y la config de módulos del grupo,
// en una sola llamada. El backend valida self/admin en cada endpoint.
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');

    if (!userId) {
        return NextResponse.json({ error: 'userId es requerido' }, { status: 400 });
    }

    try {
        // member-view comprueba que el socio pertenece al grupo y no trae datos personales
        // del resto; /groups/:slug (admin) devolvía cédula, correo y teléfono de todos.
        const groupRes = await backendFetch(`/groups/${encodeURIComponent(slug)}/member-view`, { cache: 'no-store' });
        if (!groupRes.ok) return NextResponse.json({ error: 'Grupo no encontrado' }, { status: 404 });
        const group = await groupRes.json();

        const [chargesRes, loansRes] = await Promise.all([
            backendFetch(`/charges/user/${userId}/group/${group.id}`, { cache: 'no-store' }),
            backendFetch(`/loans/user/${userId}/group/${group.id}`, { cache: 'no-store' }),
        ]);

        const fees = chargesRes.ok ? await chargesRes.json() : [];
        const loans = loansRes.ok ? await loansRes.json() : [];

        return NextResponse.json({
            group: { id: group.id, name: group.name, icon: group.icon, slug: group.slug, cycle_year: group.cycle_year, capital_books: group.capital_books === true, created_at: group.created_at, member_count: group.member_count },
            fees,
            loans,
            groupConfig: group.modules_config || {},
        });
    } catch (error) {
        console.error('Error fetching member summary:', error);
        return NextResponse.json({ error: 'Error fetching summary' }, { status: 500 });
    }
}
