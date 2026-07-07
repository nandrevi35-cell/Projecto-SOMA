"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import UserSidebar from '@/components/user/UserSidebar';
import MobileHeader from '@/components/user/MobileHeader';
import { TimeProvider } from '@/context/TimeContext';
import { AutoLogoutProvider } from '@/components/auth/AutoLogoutProvider';

export default function UserLayout({ children }: { children: React.ReactNode }) {
    const [collapsed, setCollapsed] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const router = useRouter();

    useEffect(() => {
        // Client-side auth check
        const storedUser = localStorage.getItem('soma_user');
        if (!storedUser) {
            router.replace('/login?reason=session');
            return;
        }

        try {
            const userData = JSON.parse(storedUser);
            if (!userData || !userData.id) {
                localStorage.removeItem('soma_user');
                router.replace('/login?reason=invalid');
                return;
            }
        } catch (e) {
            localStorage.removeItem('soma_user');
            router.replace('/login?reason=invalid');
            return;
        }

        setIsLoading(false);
    }, [router]);

    if (isLoading) {
        return (
            <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center">
                <div className="animate-pulse text-slate-400">Verificando sesión...</div>
            </div>
        );
    }

    return (
        <AutoLogoutProvider>
            <div className="min-h-screen bg-[#f8fafc] flex flex-col md:flex-row">
                <TimeProvider>
                    {/* Mobile Header: visible only on mobile */}
                    <MobileHeader />

                    {/* Sidebar: hidden on mobile */}
                    <div className="hidden md:block">
                        <UserSidebar collapsed={collapsed} setCollapsed={setCollapsed} />
                    </div>

                    {/* Main content: no margin on mobile, margin on desktop */}
                    <div className={`flex-1 transition-all duration-300 ml-0 ${collapsed ? 'md:ml-[80px]' : 'md:ml-[280px]'}`}>
                        {children}
                    </div>
                </TimeProvider>
            </div>
        </AutoLogoutProvider>
    );
}
