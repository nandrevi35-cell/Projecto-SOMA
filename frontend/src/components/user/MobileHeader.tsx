"use client";

import React, { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { LogOut, LayoutDashboard, Menu, X, ChevronLeft, LayoutGrid, Wallet, Banknote, Users } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

export default function MobileHeader() {
    const pathname = usePathname();
    const router = useRouter();
    const [menuOpen, setMenuOpen] = useState(false);

    // Check if we are inside a group
    const isGroupContext = pathname.startsWith('/groups/');
    const groupSlug = isGroupContext ? pathname.split('/')[2] : null;

    const handleLogout = async () => {
        try {
            await fetch('/api/auth/logout', { method: 'POST' });
            localStorage.removeItem('soma_user');
            router.push('/login');
        } catch (error) {
            console.error('Logout failed', error);
        }
    };

    return (
        <header className="md:hidden bg-emerald-950 text-white sticky top-0 z-50">
            <div className="flex items-center justify-between px-4 h-14">
                {/* Left: Back button or Logo */}
                {isGroupContext ? (
                    <Link
                        href="/dashboard"
                        className="flex items-center gap-2 text-emerald-300 hover:text-white transition-colors"
                    >
                        <ChevronLeft className="w-5 h-5" />
                        <span className="text-sm font-medium">Mis Grupos</span>
                    </Link>
                ) : (
                    <div className="flex items-center gap-2">
                        <span className="font-bold text-lg tracking-tight">SOMA</span>
                        <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-emerald-500/20 text-emerald-400">
                            USER
                        </span>
                    </div>
                )}

                {/* Right: Menu Button */}
                <button
                    onClick={() => setMenuOpen(!menuOpen)}
                    className="p-2 rounded-lg hover:bg-white/10 transition-colors"
                >
                    {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                </button>
            </div>

            {/* Dropdown Menu */}
            <AnimatePresence>
                {menuOpen && (
                    <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="bg-emerald-900 border-t border-emerald-800 overflow-hidden"
                    >
                        <nav className="p-3 space-y-1">
                            {isGroupContext && groupSlug && (
                                <>
                                    {[
                                        { name: 'Resumen', path: `/groups/${groupSlug}`, icon: LayoutGrid, exact: true },
                                        { name: 'Aportes', path: `/groups/${groupSlug}/pagos`, icon: Wallet, exact: false },
                                        { name: 'Préstamos', path: `/groups/${groupSlug}/prestamos`, icon: Banknote, exact: false },
                                        { name: 'Miembros', path: `/groups/${groupSlug}/miembros`, icon: Users, exact: false },
                                    ].map((item) => {
                                        const active = item.exact ? pathname === item.path : pathname.startsWith(item.path);
                                        return (
                                            <Link key={item.name} href={item.path} onClick={() => setMenuOpen(false)}
                                                className={`flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${active ? 'bg-white/20 text-white' : 'text-emerald-200 hover:bg-white/10'}`}>
                                                <item.icon className="w-5 h-5" />
                                                <span className="font-medium">{item.name}</span>
                                            </Link>
                                        );
                                    })}
                                    <div className="h-px bg-emerald-800 my-2" />
                                </>
                            )}
                            <Link
                                href="/dashboard"
                                onClick={() => setMenuOpen(false)}
                                className={`flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${pathname === '/dashboard'
                                        ? 'bg-white/20 text-white'
                                        : 'text-emerald-200 hover:bg-white/10'
                                    }`}
                            >
                                <LayoutDashboard className="w-5 h-5" />
                                <span className="font-medium">Mis Grupos</span>
                            </Link>

                            <button
                                onClick={() => {
                                    setMenuOpen(false);
                                    handleLogout();
                                }}
                                className="flex items-center gap-3 w-full px-4 py-3 rounded-xl text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 transition-colors"
                            >
                                <LogOut className="w-5 h-5" />
                                <span className="font-medium">Cerrar Sesión</span>
                            </button>
                        </nav>
                    </motion.div>
                )}
            </AnimatePresence>
        </header>
    );
}
