"use client";

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck, ChevronRight, Users, type LucideIcon } from 'lucide-react';
import { InstallBanner } from '@/components/pwa/InstallApp';
import { Hero, PanelLoading } from '@/components/user/panel/ui';
import { greetingOf } from '@/lib/loginResponse';
import { MemberAvatar } from '@/components/user/profile/MemberAvatar';
import { useCachedResource } from '@/lib/memoryCache';
import { fetchMemberGroups, fetchPersonalBalance, memberGroupsKey, personalBalanceKey, prefetchMemberSummaries } from '@/lib/memberSummary';
import { SavedCopyNotice } from '@/components/user/panel/SavedCopyNotice';

const ICON_MAP: Record<string, LucideIcon> = {
    PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck,
};

interface Group {
    id: string;
    slug: string;
    name: string;
    icon: string;
    created_at: string;
    member_count: number;
    cycle_year?: number | string | null;
    /** Lo administra desde el panel (docs/admin-de-grupo.md). */
    can_manage?: boolean;
}

const TODAY = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', weekday: 'long', day: 'numeric', month: 'long' });

// «Mis grupos» del socio, con la marca del panel (Dic 2026): saludo en verde bosque, sus grupos
// como tarjetas del mismo alto que llenan la fila, y su gestión personal si la tiene.
export default function UserDashboard() {
    // El layout del socio solo dibuja esto después de confirmar `soma_user`: aquí ya existe.
    const [user] = useState(() => {
        try { return JSON.parse(localStorage.getItem('soma_user') || 'null'); } catch { return null; }
    });
    const userId: string | null = user?.id ?? null;
    const firstName = greetingOf(user);
    const avatar = typeof user?.avatar === 'string' ? user.avatar : null;
    // Con copia en el navegador: al abrir se ve lo último al instante y se actualiza por detrás.
    const groupsResource = useCachedResource<Group[]>(userId ? memberGroupsKey(userId) : null, () => fetchMemberGroups<Group>(userId!), { persist: true });
    // Saldo de su gestión personal; `null` si no la tiene habilitada.
    const personalResource = useCachedResource(userId ? personalBalanceKey(userId) : null, fetchPersonalBalance, { persist: true });
    const groups = useMemo(() => groupsResource.data ?? [], [groupsResource.data]);
    const personalBalance = personalResource.data?.balance ?? null;

    // Mientras mira sus grupos, se adelanta el resumen de cada uno: al tocarlo ya está.
    const slugsKey = groups.map((group) => group.slug).join(',');
    useEffect(() => {
        if (!userId || !slugsKey) return;
        return prefetchMemberSummaries(slugsKey.split(','), userId);
    }, [userId, slugsKey]);

    if (groupsResource.loading) return <PanelLoading label="Cargando tus grupos…" />;

    // El ciclo más reciente primero.
    const sorted = [...groups].sort((a, b) => Number(b.cycle_year || 0) - Number(a.cycle_year || 0));

    return (
        <div className="screen-enter mx-auto max-w-5xl space-y-3 p-4 md:space-y-4 md:p-8">
            <Hero>
                <Link href="/dashboard/perfil" aria-label="Mi perfil" className="press float-right ml-3 rounded-full ring-4 ring-[#C9A24A]/40">
                    <MemberAvatar avatar={avatar} initials={(firstName || 'S')[0].toUpperCase()} size={52} />
                </Link>
                <p className="text-[13px] text-[#CFE0D2] first-letter:uppercase">{TODAY.format(new Date())}</p>
                <h1 className="mt-1 font-display text-[30px] font-extrabold leading-tight tracking-tight md:text-4xl">{firstName ? `Hola, ${firstName}` : 'Hola'}</h1>
                <p className="mt-1.5 text-sm text-[#CFE0D2]">
                    {groups.length === 0 ? 'Todavía no estás en ningún grupo.' : `Estás en ${groups.length} ${groups.length === 1 ? 'grupo' : 'grupos'}. Entra a uno para ver lo que debes y lo que ahorraste.`}
                </p>
            </Hero>

            <SavedCopyNotice savedAt={groupsResource.savedAt} failed={Boolean(groupsResource.savedAt && groupsResource.error)} />
            {groupsResource.error && !groupsResource.data ? <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{groupsResource.error}</p> : null}

            {/* Si el navegador ofrece instalar SOMA como app (PWA), un aviso corto que se puede cerrar. */}
            <InstallBanner />

            {personalBalance !== null && (
                <Link href="/dashboard/personal" className="press flex items-center gap-4 rounded-[26px] bg-[#F5ECD3] p-4 text-[#13251A] sm:p-5">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#C9A24A] text-[#13251A]"><Wallet className="h-6 w-6" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-[#7A5B12]">Mis finanzas</span>
                        <span className="block font-display text-2xl font-extrabold tabular-nums">{new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(personalBalance)}</span>
                        <span className="block text-sm text-[#5B4410]">Tu saldo, tus movimientos y tus metas</span>
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-[#7A5B12]" aria-hidden="true" />
                </Link>
            )}

            <section aria-labelledby="my-groups" className="pt-2">
                <h2 id="my-groups" className="mb-2 px-1 text-[11.5px] font-bold uppercase tracking-[0.1em] text-[#4B5A50]">Mis grupos</h2>
                {sorted.length === 0 ? (
                    <div className="rounded-[26px] bg-white p-8 text-center shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)]">
                        <Building2 className="mx-auto h-10 w-10 text-[#A7AFA9]" aria-hidden="true" />
                        <p className="mt-3 font-display text-lg font-extrabold text-[#13251A]">No perteneces a ningún grupo</p>
                        <p className="mx-auto mt-1 max-w-sm text-sm text-[#4B5A50]">Pide al administrador que te agregue a un grupo.</p>
                    </div>
                ) : (
                    // Filas completas: 2 grupos van mitad y mitad, 3 llenan la fila; nunca un hueco a la derecha.
                    <div className="flex flex-wrap gap-3 md:gap-4 [&>*]:min-w-[260px] [&>*]:flex-1 [&>*]:basis-[calc(33.333%-1rem)]">
                        {sorted.map((group) => {
                            const Icon = ICON_MAP[group.icon || 'PiggyBank'] || PiggyBank;
                            return (
                                <div key={group.id} className="flex flex-col overflow-hidden rounded-[26px] bg-white text-[#13251A] shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)] transition-shadow hover:shadow-[0_1px_0_rgba(19,37,26,0.06),0_14px_28px_-12px_rgba(19,37,26,0.35)]">
                                <Link
                                    href={`/groups/${group.slug}`}
                                    className="press group flex flex-1 flex-col p-5"
                                >
                                    <span className="flex items-center justify-between gap-3">
                                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1E4D2B] text-[#C9A24A]"><Icon className="h-6 w-6" aria-hidden="true" /></span>
                                        <span className="flex flex-wrap justify-end gap-1.5">
                                            {group.can_manage && <span className="inline-flex items-center gap-1 rounded-full bg-[#1E4D2B] px-3 py-1 text-xs font-bold text-[#F6F5F0]"><ShieldCheck className="h-3.5 w-3.5 text-[#C9A24A]" aria-hidden="true" />Admin</span>}
                                            {group.cycle_year && <span className="rounded-full bg-[#F5ECD3] px-3 py-1 text-xs font-bold text-[#7A5B12]">Ciclo {group.cycle_year}</span>}
                                        </span>
                                    </span>
                                    <span className="mt-4 font-display text-xl font-extrabold leading-tight">{group.name}</span>
                                    <span className="mb-4 mt-1 flex items-center gap-1.5 text-sm text-[#4B5A50]"><Users className="h-4 w-4" aria-hidden="true" />{group.member_count} {group.member_count === 1 ? 'socio' : 'socios'}</span>
                                    <span className="mt-auto flex items-center justify-between border-t border-[#EFEDE6] pt-3 text-sm font-extrabold text-[#1E4D2B]">
                                        Entrar al grupo
                                        <ChevronRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                                    </span>
                                </Link>
                                {/* Administrador del grupo: ve el panel completo de ESTE grupo (sin configurar). */}
                                {group.can_manage && (
                                    <Link
                                        href={`/admin/groups/${group.slug}`}
                                        className="press group/admin flex min-h-12 items-center gap-3 bg-[#1E4D2B] px-5 py-3 text-sm font-extrabold text-[#F6F5F0] hover:bg-[#173C21]"
                                    >
                                        <ShieldCheck className="h-5 w-5 shrink-0 text-[#C9A24A]" aria-hidden="true" />
                                        <span className="min-w-0 flex-1">Administrar grupo<span className="block text-xs font-semibold text-[#CFE0D2]">Caja, préstamos, reportes y cierre</span></span>
                                        <ChevronRight className="h-5 w-5 shrink-0 transition-transform group-hover/admin:translate-x-0.5" aria-hidden="true" />
                                    </Link>
                                )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>
        </div>
    );
}
