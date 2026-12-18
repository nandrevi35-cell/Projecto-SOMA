import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

// Datos consolidados del miembro para el panel "Resumen" y "Mis Préstamos":
// cargos (todos los tipos), préstamos propios y la config de módulos del grupo,
// en una sola llamada. El backend valida self/admin en cada endpoint.

// Id de cada grupo por su slug, recordado en este servidor: con él, el grupo, los cargos y los
// préstamos se piden a la vez en lugar de uno tras otro (la primera vez de cada grupo sí espera).
// Si el slug llegara a apuntar a otro grupo, se nota al comparar y se vuelve a pedir bien.
const groupIds = new Map<string, string>();
const MAX_REMEMBERED = 500;

function rememberGroup(slug: string, id: string) {
    if (groupIds.size >= MAX_REMEMBERED && !groupIds.has(slug)) groupIds.clear();
    groupIds.set(slug, id);
}

const memberData = (userId: string, groupId: string) => Promise.all([
    backendFetch(`/charges/user/${userId}/group/${groupId}`, { cache: 'no-store' }),
    backendFetch(`/loans/user/${userId}/group/${groupId}`, { cache: 'no-store' }),
]);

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
        const knownId = groupIds.get(slug);
        const early = knownId ? memberData(userId, knownId) : null;
        // Si el grupo no se ve (no es socio), lo pedido por adelantado se descarta sin esperar.
        early?.catch(() => undefined);
        const groupRes = await backendFetch(`/groups/${encodeURIComponent(slug)}/member-view`, { cache: 'no-store' });
        if (!groupRes.ok) return NextResponse.json({ error: 'Grupo no encontrado' }, { status: 404 });
        const group = await groupRes.json();
        rememberGroup(slug, group.id);

        const [chargesRes, loansRes] = await (early && knownId === group.id ? early : memberData(userId, group.id));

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
