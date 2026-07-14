"use client";

import React, { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { LogOut, LayoutDashboard, Users, Wallet, Banknote, LayoutGrid } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

export default function UserSidebar({ collapsed, setCollapsed }: { collapsed: boolean; setCollapsed: (v: boolean) => void }) {
    const pathname = usePathname();
    const router = useRouter();
    const [isMobile, setIsMobile] = useState(false);
    const [groupConfig, setGroupConfig] = useState<any>(null);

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

    // Fetch group config when in group context
    useEffect(() => {
        if (isGroupContext && groupSlug) {
            const fetchConfig = async () => {
                try {
                    const res = await fetch(`/api/user/groups/${groupSlug}/member-view`);
                    if (res.ok) {
                        const data = await res.json();
                        setGroupConfig(data.modules_config || {});
                    }
                } catch (error) {
                    console.error('Error fetching group config for sidebar:', error);
                }
            };
            fetchConfig();
        } else {
            setGroupConfig(null);
        }
    }, [isGroupContext, groupSlug]);

    const handleLogout = async () => {
        try {
            await fetch('/api/auth/logout', { method: 'POST' });
            localStorage.removeItem('soma_user');
            router.push('/login');
        } catch (error) {
            console.error('Logout failed', error);
        }
    };

    // Dynamic Navigation Items
    let navItems = [];

    if (isGroupContext) {
        // Resumen: vista ejecutiva (landing del grupo)
        navItems.push({
            name: 'Resumen',
            path: `/groups/${groupSlug}`,
            icon: LayoutGrid
        });

        // Aportes: detalle por periodo (cuotas / agasajo / gestión)
        const hasAportes =
            groupConfig?.fees?.enabled ||
            groupConfig?.agasajo?.enabled ||
            groupConfig?.adminFee?.enabled;
        if (hasAportes) {
            navItems.push({
                name: 'Aportes',
                path: `/groups/${groupSlug}/pagos`,
                icon: Wallet
            });
        }

        // Préstamos: amortización + progreso
        if (groupConfig?.loans?.enabled) {
            navItems.push({
                name: 'Préstamos',
                path: `/groups/${groupSlug}/prestamos`,
                icon: Banknote
            });
        }

        // Miembros: roster del grupo
        navItems.push({
            name: 'Miembros',
            path: `/groups/${groupSlug}/miembros`,
            icon: Users
        });
    } else {
        // Outside group (Dashboard)
        navItems.push({
            name: 'Mis Grupos',
            path: '/dashboard',
            icon: LayoutDashboard
        });
    }

    const sidebarClass = isGroupContext
        ? `fixed left-0 top-0 h-screen bg-gradient-to-b from-emerald-900 to-emerald-950 text-white z-50 flex flex-col transition-all duration-300 ${collapsed ? 'w-[80px]' : 'w-[280px]'}`
        : `fixed left-0 top-0 h-screen bg-emerald-950 text-white z-50 flex flex-col transition-all duration-300 ${collapsed ? 'w-[80px]' : 'w-[280px]'}`;

    return (
        <motion.div
            className={sidebarClass}
            initial={false}
        >
            {/* Logo Area */}
            <div className={`h-20 flex items-center justify-between px-6 border-b border-emerald-900`}>
                <AnimatePresence mode="wait">
                    {!collapsed && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="flex items-center gap-2"
                        >
                            <span className="font-bold text-xl tracking-tight uppercase">Soma</span>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold tracking-widest ${isGroupContext ? 'bg-white/10 text-emerald-100 border border-white/10' : 'bg-emerald-500/20 text-emerald-400'}`}>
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
                                    ? (isGroupContext
                                        ? 'bg-white/10 text-white shadow-xl backdrop-blur-md border border-white/10'
                                        : 'bg-emerald-500/10 text-emerald-400 shadow-xl border border-emerald-500/20')
                                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                                    }`}
                            >
                                <item.icon className={`w-5 h-5 transition-transform duration-300 ${isActive ? 'text-emerald-400 scale-110' : 'text-slate-500 group-hover:text-emerald-300'}`} />
                                {!collapsed && (
                                    <span className={`font-bold text-sm tracking-wide transition-all ${isActive ? 'translate-x-1' : ''}`}>
                                        {item.name}
                                    </span>
                                )}
                                {isActive && (
                                    <motion.div
                                        layoutId="active-pill"
                                        className="absolute left-0 w-1 h-6 bg-emerald-400 rounded-r-full"
                                    />
                                )}
                            </Link>
                        );
                    })}
                </AnimatePresence>
            </nav>

            {/* User Footer / Back to Dashboard */}
            <div className={`p-6 border-t border-emerald-900/50 space-y-2`}>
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
