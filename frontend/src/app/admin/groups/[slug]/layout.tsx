import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { backendFetch } from '@/lib/backendFetch';

interface ManagedGroup {
    id: string;
    slug: string | null;
    can_manage?: boolean;
}

/**
 * Un socio entra a esta página solo si administra ESTE grupo (docs/admin-de-grupo.md).
 * El backend vuelve a comprobarlo en cada ruta; esto solo evita mostrarle un panel vacío.
 */
export default async function GroupAdminGate({
    children,
    params,
}: {
    children: React.ReactNode;
    params: Promise<{ slug: string }>;
}) {
    const cookieStore = await cookies();
    let session: { role?: string; id?: string } = {};
    try {
        session = JSON.parse(cookieStore.get('soma_session')?.value ?? '{}');
    } catch {
        session = {};
    }
    if (session.role !== 'user') return <>{children}</>;

    const { slug } = await params;
    let allowed = false;
    if (session.id) {
        try {
            const res = await backendFetch(`/groups/user/${encodeURIComponent(session.id)}`, { cache: 'no-store' });
            const groups: ManagedGroup[] = res.ok ? await res.json() : [];
            allowed = groups.some((g) => g.can_manage && (g.slug === slug || g.id === slug));
        } catch {
            allowed = false;
        }
    }
    if (!allowed) redirect('/dashboard');
    return <>{children}</>;
}
