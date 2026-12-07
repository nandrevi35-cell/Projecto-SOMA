"use client";

import React, { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import UserSidebar from '@/components/user/UserSidebar';
import MobileHeader, { memberGroupSlug } from '@/components/user/MobileHeader';
import { TimeProvider } from '@/context/TimeContext';
import { AutoLogoutProvider } from '@/components/auth/AutoLogoutProvider';
import { storedUserFrom } from '@/lib/loginResponse';

export default function UserLayout({ children }: { children: React.ReactNode }) {
    const [collapsed, setCollapsed] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const router = useRouter();
    const pathname = usePathname();

    useEffect(() => {
        // Client-side auth check
        const storedUser = localStorage.getItem('soma_user');
        if (!storedUser) {
            router.replace('/login?reason=session');
            return;
        }

        try {
            const userData = storedUserFrom(JSON.parse(storedUser));
            if (!userData) {
                localStorage.removeItem('soma_user');
                router.replace('/login?reason=invalid');
                return;
            }
            // Ingresos anteriores guardaban la fila completa (cédula, teléfono…): se recorta.
            const trimmed = JSON.stringify(userData);
            if (trimmed !== storedUser) localStorage.setItem('soma_user', trimmed);
        } catch (e) {
            localStorage.removeItem('soma_user');
            router.replace('/login?reason=invalid');
            return;
        }

        setIsLoading(false);
    }, [router]);

    if (isLoading) {
        return (
            <div className="min-h-screen bg-[#F6F5F0] flex items-center justify-center">
                <div className="animate-pulse text-slate-400">Verificando sesión...</div>
            </div>
        );
    }

    return (
        <AutoLogoutProvider>
            <div className="flex min-h-screen flex-col bg-[#F6F5F0] lg:flex-row">
                <TimeProvider>
                    {/* Mobile Header: visible only on mobile */}
                    <MobileHeader />

                    {/* Sidebar: hidden on mobile */}
                    <div className="hidden lg:block">
                        <UserSidebar collapsed={collapsed} setCollapsed={setCollapsed} />
                    </div>

                    {/* Main content: no margin on mobile, margin on desktop */}
                    <div data-member-content className={`ml-0 min-w-0 flex-1 transition-all duration-300 lg:pb-0 ${memberGroupSlug(pathname) ? 'pb-[calc(4.5rem+env(safe-area-inset-bottom))]' : ''} ${collapsed ? 'lg:ml-[80px]' : 'lg:ml-[280px]'}`}>
                        {children}
                    </div>
                </TimeProvider>
            </div>
        </AutoLogoutProvider>
    );
}
