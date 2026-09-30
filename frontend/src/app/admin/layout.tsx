import MobileAdminShell from '@/components/admin/MobileAdminShell';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import React from 'react';
import { AutoLogoutProvider } from '@/components/auth/AutoLogoutProvider';
import { TimeProvider } from '@/context/TimeContext';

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

    try {
        const session = JSON.parse(sessionCookie.value);
        if (session.role !== 'admin') {
            redirect('/dashboard'); // Or unauthorized page
        }
    } catch (e) {
        // Invalid cookie
        redirect('/login');
    }

    return (
        <AutoLogoutProvider>
            <TimeProvider>
                <MobileAdminShell enabled={cookieStore.get('soma_mobile_shell')?.value === '1'}>{children}</MobileAdminShell>
            </TimeProvider>
        </AutoLogoutProvider>
    );
}
