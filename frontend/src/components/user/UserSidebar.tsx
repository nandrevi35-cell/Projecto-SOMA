"use client";

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { logout } from '@/lib/logout';
import { LogOut, LayoutDashboard, Wallet } from 'lucide-react';
import { MemberAvatar, storedInitials, useStoredUser } from './profile/MemberAvatar';
import { greetingOf } from '@/lib/loginResponse';
import { memberSections } from './memberNav';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { useCachedResource } from '@/lib/memoryCache';
import { fetchPersonalBalance, personalBalanceKey } from '@/lib/memberSummary';

export default function UserSidebar({ collapsed, setCollapsed }: { collapsed: boolean; setCollapsed: (v: boolean) => void }) {
    const pathname = usePathname();
    const user = useStoredUser();
    const [isMobile, setIsMobile] = useState(false);
    // Solo quien tiene la gestión personal habilitada ve el acceso. Comparte la petición (y la
    // copia guardada) con la tarjeta de «Mis grupos»: una sola llamada liviana.
    const personal = useCachedResource(user?.id ? personalBalanceKey(user.id) : null, fetchPersonalBalance, { persist: true });
    const hasPersonal = personal.data?.balance !== null && personal.data?.balance !== undefined;

    // Check if we are inside a group
    // Path structure: /groups/[slug]
    const isGroupContext = pathname.startsWith('/groups/');
    const groupSlug = isGroupContext ? pathname.split('/')[2] : null;

    useEffect(() => {
        const checkMobile = () => {
            if (window.innerWidth < 768) {
                setIsMobile(true);
                setCollapsed(true);
            } else {
                setIsMobile(false);
            }
        };
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, [setCollapsed]);

    const handleLogout = logout;

    // Dynamic Navigation Items
    let navItems = [];

    if (isGroupContext && groupSlug) {
        // Inicio · Pagos · Préstamo · Grupo: la misma lista que la barra inferior del celular.
        // "Mis Grupos" ya está en el pie de la barra.
        navItems.push(...memberSections(groupSlug).map(({ name, path, icon }) => ({ name, path, icon })));
    } else {
        // Outside group (Dashboard)
        navItems.push({
            name: 'Mis Grupos',
            path: '/dashboard',
            icon: LayoutDashboard
        });
    }
    if (hasPersonal) {
        navItems.push({ name: 'Mi gestión personal', path: '/dashboard/personal', icon: Wallet });
    }

    const sidebarClass = `fixed left-0 top-0 h-screen bg-[#1E4D2B] text-[#F6F5F0] z-50 flex flex-col transition-all duration-300 ${collapsed ? 'w-[80px]' : 'w-[280px]'}`;

    return (
        <motion.div
            className={sidebarClass}
            initial={false}
        >
            {/* Logo Area */}
            <div className={`h-20 flex items-center justify-between px-6 border-b border-white/10`}>
                <AnimatePresence mode="wait">
                    {!collapsed && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="flex items-center gap-2"
                        >
                            <span className="font-display font-extrabold text-xl tracking-tight uppercase">Soma</span>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold tracking-widest bg-[#C9A24A]/20 text-[#F5ECD3] border border-[#C9A24A]/30`}>
                                {isGroupContext ? 'GRUPO' : 'USUARIO'}
                            </span>
                        </motion.div>
                    )}
                </AnimatePresence>

                <button
                    onClick={() => setCollapsed(!collapsed)}
                    className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-100/50 hover:text-white transition-colors"
                >
                    {collapsed ? (
                        <div className="w-8 h-8 flex items-center justify-center font-black text-xl text-emerald-400">S</div>
                    ) : (
                        <ChevronLeftIcon className="w-5 h-5" />
                    )}
                </button>
            </div>

            {/* Navigation */}
            <nav className="flex-1 py-10 px-4 space-y-2 overflow-y-auto">
                <AnimatePresence>
                    {navItems.map((item) => {
                        // Las rutas "raíz" (Dashboard y Resumen del grupo) solo se marcan
                        // activas con match exacto; el resto también en sus subrutas.
                        const isRoot = item.path === '/dashboard' || item.path === `/groups/${groupSlug}`;
                        const isActive = pathname === item.path || (!isRoot && pathname.startsWith(item.path + '/'));

                        return (
                            <Link
                                key={item.name}
                                href={item.path}
                                className={`flex items-center gap-3 px-4 py-3.5 rounded-2xl transition-all duration-300 group relative overflow-hidden ${isActive
                                    ? 'bg-[#F5ECD3] text-[#1E4D2B] shadow-xl'
                                    : 'text-[#CFE0D2] hover:bg-white/10 hover:text-white'
                                    }`}
                            >
                                <item.icon className={`w-5 h-5 transition-transform duration-300 ${isActive ? 'text-[#1E4D2B] scale-110' : 'text-[#9FBBA6] group-hover:text-[#F5ECD3]'}`} />
                                {!collapsed && (
                                    <span className={`font-bold text-sm tracking-wide transition-all ${isActive ? 'translate-x-1' : ''}`}>
                                        {item.name}
                                    </span>
                                )}
                                {isActive && (
                                    <motion.div
                                        layoutId="active-pill"
                                        className={`absolute left-0 w-1 h-6 rounded-r-full bg-[#C9A24A]`}
                                    />
                                )}
                            </Link>
                        );
                    })}
                </AnimatePresence>
            </nav>

            {/* User Footer / Back to Dashboard */}
            <div className={`p-6 border-t space-y-2 border-white/10`}>
                <Link
                    href="/dashboard/perfil"
                    aria-current={pathname === '/dashboard/perfil' ? 'page' : undefined}
                    className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-2xl transition-all ${pathname === '/dashboard/perfil' ? 'bg-[#F5ECD3] text-[#1E4D2B]' : 'text-[#F6F5F0] hover:bg-white/10'} ${collapsed ? 'justify-center px-0' : ''}`}
                >
                    <MemberAvatar avatar={user?.avatar} initials={storedInitials(user)} size={36} />
                    {!collapsed && (
                        <span className="min-w-0">
                            <span className="block truncate font-bold text-sm">{greetingOf(user) || 'Mi perfil'}</span>
                            <span className={`block text-xs ${pathname === '/dashboard/perfil' ? 'text-[#5B4410]' : 'text-[#9FBBA6]'}`}>Mi perfil</span>
                        </span>
                    )}
                </Link>
                {isGroupContext && (
                    <Link
                        href="/dashboard"
                        className={`flex items-center gap-3 w-full px-4 py-3.5 rounded-2xl text-emerald-100/60 hover:bg-white/5 hover:text-white transition-all ${collapsed ? 'justify-center px-0' : ''}`}
                    >
                        <LayoutDashboard className="w-5 h-5 shrink-0" />
                        {!collapsed && <span className="font-bold text-sm">Mis Grupos</span>}
                    </Link>
                )}

                <button
                    onClick={handleLogout}
                    className={`flex items-center gap-3 w-full px-4 py-3.5 rounded-2xl text-rose-400/80 hover:bg-rose-500/10 hover:text-rose-400 transition-all ${collapsed ? 'justify-center px-0' : ''}`}
                >
                    <LogOut className="w-5 h-5 shrink-0" />
                    {!collapsed && <span className="font-bold text-sm">Cerrar Sesión</span>}
                </button>
            </div>
        </motion.div>
    );
}

function ChevronLeftIcon({ className }: { className: string }) {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className={className}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
        </svg>
    );
}
