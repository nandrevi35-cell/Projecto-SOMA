"use client";

import React from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { MemberAvatar, storedInitials, useStoredUser } from './profile/MemberAvatar';
import { memberSections, isSectionActive } from './memberNav';
import NavIndicator from '@/components/ui/NavIndicator';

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
    const user = useStoredUser();
    const onProfile = pathname === '/dashboard/perfil';

    // "Mis grupos" queda en la barra superior; la inferior es solo para las 4 secciones.
    const tabs = groupSlug ? memberSections(groupSlug).map((section) => ({ ...section, active: isSectionActive(section, pathname) })) : [];

    return (
        <>
            <header className="sticky top-0 z-50 bg-[#1E4D2B] text-[#F6F5F0] lg:hidden">
                <div className="flex h-14 items-center justify-between gap-2 px-2">
                    {groupSlug ? (
                        <Link
                            href="/dashboard"
                            className="flex min-h-11 items-center gap-1 rounded-xl px-2 text-[#CFE0D2] transition-colors hover:text-white active:bg-white/10"
                        >
                            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                            <span className="text-sm font-medium">Mis grupos</span>
                        </Link>
                    ) : (
                        <span className="px-2 text-lg font-bold tracking-tight">SOMA</span>
                    )}
                    {/* El avatar abre el perfil (docs/perfil.md); «Cerrar sesión» está ahí. */}
                    <Link
                        href="/dashboard/perfil"
                        aria-label="Mi perfil"
                        aria-current={onProfile ? 'page' : undefined}
                        className="flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-medium text-[#CFE0D2] transition-colors hover:text-white active:bg-white/10"
                    >
                        <span className="hidden min-[360px]:inline">Mi perfil</span>
                        <MemberAvatar avatar={user?.avatar} initials={storedInitials(user)} size={34} className="ring-2 ring-[#C9A24A]/50" />
                    </Link>
                </div>
            </header>

            {tabs.length > 0 && (
                <nav aria-label="Secciones del grupo" className="[--nav-pill:#F5ECD3] fixed inset-x-0 bottom-0 z-40 border-t border-[#E4E1D6] bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur lg:hidden">
                    <div className="relative mx-auto flex max-w-lg">
                        <NavIndicator index={tabs.findIndex((t) => t.active)} count={tabs.length} textClass="text-xs" />
                        {tabs.map(({ name, path, icon: Icon, active }) => (
                            <Link
                                key={name}
                                href={path}
                                aria-current={active ? 'page' : undefined}
                                className={`press relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-bold ${active ? 'text-[#1E4D2B]' : 'text-[#6B776F]'}`}
                            >
                                <span className="flex h-7 w-12 items-center justify-center rounded-full"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                                {name}
                            </Link>
                        ))}
                    </div>
                </nav>
            )}
        </>
    );
}
