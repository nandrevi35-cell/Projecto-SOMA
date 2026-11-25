"use client";

import React from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { logout } from '@/lib/logout';
import { LogOut, LayoutDashboard, ChevronLeft, LayoutGrid, Users } from 'lucide-react';

/** Rutas del socio con barra inferior: dentro de un grupo hay más de un destino. */
export function memberGroupSlug(pathname: string): string | null {
    return pathname.startsWith('/groups/') ? pathname.split('/')[2] || null : null;
}

/**
 * Celular: barra superior corta (volver + salir) y barra inferior con las secciones
 * del grupo, en la zona del pulgar. Antes todo vivía en un menú desplegable.
 */
export default function MobileHeader() {
    const pathname = usePathname();
    const groupSlug = memberGroupSlug(pathname);

    const tabs = groupSlug ? [
        { name: 'Resumen', path: `/groups/${groupSlug}`, icon: LayoutGrid, active: pathname === `/groups/${groupSlug}` },
        { name: 'Miembros', path: `/groups/${groupSlug}/miembros`, icon: Users, active: pathname.startsWith(`/groups/${groupSlug}/miembros`) },
        { name: 'Mis grupos', path: '/dashboard', icon: LayoutDashboard, active: false },
    ] : [];

    return (
        <>
            <header className="sticky top-0 z-50 bg-emerald-950 text-white lg:hidden">
                <div className="flex h-14 items-center justify-between gap-2 px-2">
                    {groupSlug ? (
                        <Link
                            href="/dashboard"
                            className="flex min-h-11 items-center gap-1 rounded-xl px-2 text-emerald-200 transition-colors hover:text-white active:bg-white/10"
                        >
                            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                            <span className="text-sm font-medium">Mis grupos</span>
                        </Link>
                    ) : (
                        <span className="px-2 text-lg font-bold tracking-tight">SOMA</span>
                    )}
                    <button
                        type="button"
                        onClick={() => { void logout(); }}
                        className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-emerald-200 transition-colors hover:text-white active:bg-white/10"
                    >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        Salir
                    </button>
                </div>
            </header>

            {tabs.length > 0 && (
                <nav aria-label="Secciones del grupo" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur lg:hidden">
                    <div className="mx-auto flex max-w-lg">
                        {tabs.map(({ name, path, icon: Icon, active }) => (
                            <Link
                                key={name}
                                href={path}
                                aria-current={active ? 'page' : undefined}
                                className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-bold transition-colors ${active ? 'text-emerald-700' : 'text-slate-500 active:bg-slate-100'}`}
                            >
                                <span className={`flex h-7 w-12 items-center justify-center rounded-full ${active ? 'bg-emerald-100' : ''}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
                                {name}
                            </Link>
                        ))}
                    </div>
                </nav>
            )}
        </>
    );
}
