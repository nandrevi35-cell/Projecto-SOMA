import MobileAdminShell from '@/components/admin/MobileAdminShell';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import React from 'react';
import { AutoLogoutProvider } from '@/components/auth/AutoLogoutProvider';
import { TimeProvider } from '@/context/TimeContext';
import { AdminAccessProvider } from '@/context/AdminAccessContext';

export default async function AdminLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get('soma_session');

    if (!sessionCookie) {
        redirect('/login');
    }

    // Un socio llega aquí solo como administrador de un grupo (docs/admin-de-grupo.md):
    // el middleware lo deja pasar únicamente a /admin/groups/<slug>, y el layout de esa
    // página comprueba con el backend que de verdad administre ESE grupo.
    let role: unknown;
    try {
        role = JSON.parse(sessionCookie.value)?.role;
    } catch {
        role = undefined;
    }
    // redirect() lanza: va fuera del try para que no lo atrape el catch.
    if (role === undefined) redirect('/login');
    if (role !== 'admin' && role !== 'user') redirect('/dashboard');
    const mode: 'main' | 'group' = role === 'admin' ? 'main' : 'group';

    return (
        <AutoLogoutProvider>
            <AdminAccessProvider mode={mode}>
                <TimeProvider>
                    <MobileAdminShell enabled={cookieStore.get('soma_mobile_shell')?.value === '1'}>{children}</MobileAdminShell>
                </TimeProvider>
            </AdminAccessProvider>
        </AutoLogoutProvider>
    );
}
