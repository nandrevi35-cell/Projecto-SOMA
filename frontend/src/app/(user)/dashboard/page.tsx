"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck, ExternalLink, Calendar, Users } from 'lucide-react';
import { useTime } from '@/context/TimeContext';
import { InstallBanner } from '@/components/pwa/InstallApp';

const ICON_MAP: any = {
    PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck
};

interface Group {
    id: string;
    slug: string;
    name: string;
    icon: string;
    created_at: string;
    member_count: number;
}

export default function UserDashboard() {
    const [groups, setGroups] = useState<Group[]>([]);
    const [loading, setLoading] = useState(true);
    const [user, setUser] = useState<any>(null);
    // Saldo de su gestión personal; `null` si no la tiene habilitada.
    const [personalBalance, setPersonalBalance] = useState<number | null>(null);

    useEffect(() => {
        const load = async () => {
            const stored = localStorage.getItem('soma_user');
            if (!stored) {
                // Redirect to login?
                return;
            }
            const u = JSON.parse(stored);
            setUser(u);

            try {
                void fetch('/api/user/personal', { cache: 'no-store' })
                    .then(async response => {
                        if (!response.ok) return setPersonalBalance(null);
                        const personal = await response.json();
                        setPersonalBalance(Number(personal?.summary?.personal_balance ?? 0));
                    })
                    .catch(() => setPersonalBalance(null));
                // Direct backend call or proxy? Let's use a new proxy route I'll create shortly
                // /api/user/groups/user/[userId]
                const res = await fetch(`/api/user/groups/user/${u.id}`);
                if (res.ok) {
                    const data = await res.json();
                    setGroups(data);
                }
            } catch (e) {
                console.error(e);
            } finally {
                setLoading(false);
            }
        }
        load();
    }, []);


    if (loading) return <div className="min-h-screen flex items-center justify-center text-slate-400">Cargando tus grupos...</div>;

    return (
        <div className="mx-auto min-h-screen max-w-[1200px] space-y-6 p-4 md:space-y-8 md:p-8">
            <header className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="break-words text-2xl font-bold text-slate-900 sm:text-3xl">Hola, {user?.first_name} 👋</h1>
                    <p className="text-slate-500 mt-1 font-medium">Bienvenido a tu panel financiero.</p>
                </div>
                <div className="hidden md:flex items-center gap-3 bg-white px-4 py-2 rounded-2xl border border-slate-200 shadow-sm text-sm text-slate-600 font-medium">
                    <Calendar className="w-4 h-4 text-emerald-600" />
                    <span>{new Date().toLocaleDateString('es-ES', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                </div>
            </header>

            {/* Si el navegador ofrece instalar SOMA como app (PWA), un aviso corto que se puede cerrar. */}
            <InstallBanner />

            {/* El acceso al estado de los grupos también debe ser visible en móvil. */}
            {personalBalance !== null && (
                <Link href="/dashboard/personal" className="flex items-center gap-4 rounded-3xl bg-[#1E4D2B] p-5 text-[#F6F5F0] shadow-sm transition hover:bg-[#245A33] sm:p-6">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#C9A24A] text-[#13251A]"><Wallet className="h-6 w-6" /></div>
                    <div className="min-w-0 flex-1">
                        <h2 className="text-sm font-semibold text-white/75">Mis finanzas</h2>
                        <p className="font-display text-2xl font-semibold tabular-nums">{new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(personalBalance)}</p>
                        <p className="text-sm text-white/65">Tu saldo, tus movimientos y tus metas</p>
                    </div>
                    <ExternalLink className="h-5 w-5 shrink-0 text-[#C9A24A]" />
                </Link>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:gap-6">
                <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex items-center gap-4 relative overflow-hidden group">
                    {/* Decoration */}
                    <div className="absolute right-0 top-0 w-24 h-24 bg-emerald-50 rounded-full -mr-8 -mt-8 transition-transform group-hover:scale-110" />
                    <div className="w-12 h-12 bg-emerald-100 rounded-2xl flex items-center justify-center text-emerald-600 relative z-10">
                        <Briefcase className="w-6 h-6" />
                    </div>
                    <div className="relative z-10">
                        <p className="text-sm text-slate-500 font-medium">Grupos Activos</p>
                        <p className="text-2xl font-bold text-slate-900">{groups.length}</p>
                    </div>
                </div>
                <div className="hidden rounded-3xl border border-emerald-100 bg-gradient-to-r from-emerald-50 to-teal-50 p-6 sm:col-span-2 sm:flex sm:items-center sm:gap-4 sm:overflow-hidden">
                    <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-emerald-600 shadow-sm shrink-0">
                        <PiggyBank className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-sm text-emerald-800 font-bold">Entra a un grupo para ver tu detalle</p>
                    </div>
                </div>
            </div>

            <section>
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                        <Target className="w-5 h-5 text-emerald-600" />
                        Mis Grupos
                    </h2>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-6 lg:grid-cols-3">
                    {groups.length === 0 ? (
                        <div className="col-span-full py-16 text-center bg-white rounded-3xl border border-slate-100 shadow-sm">
                            <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-6">
                                <Building2 className="w-8 h-8 text-slate-300" />
                            </div>
                            <h3 className="text-lg font-bold text-slate-700">No perteneces a ningún grupo</h3>
                            <p className="mx-auto mt-2 mb-6 max-w-sm text-slate-500">Pide al administrador que te agregue a un grupo.</p>
                        </div>
                    ) : (
                        groups.map((group) => {
                            const Icon = ICON_MAP[group.icon || 'PiggyBank'] || PiggyBank;
                            const date = new Date(group.created_at).toLocaleDateString();

                            return (
                                <Link href={`/groups/${group.slug}`} key={group.id} className="block group relative transform hover:-translate-y-1 transition-all duration-300">
                                    <div className="h-full bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-xl hover:border-emerald-500/30 transition-all relative">
                                        {/* Card Header Background */}
                                        <div className="relative h-16 overflow-hidden bg-gradient-to-r from-emerald-600 to-teal-500 sm:h-24">
                                            <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
                                            <div className="absolute right-4 top-4 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold text-white flex items-center gap-1">
                                                <Users className="w-3 h-3" /> {group.member_count}
                                            </div>
                                        </div>

                                        {/* Content */}
                                        <div className="relative p-4 pt-0 sm:p-6 sm:pt-0">
                                            {/* Floating Icon */}
                                            <div className="-mt-6 mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-slate-50 bg-white text-emerald-600 shadow-lg transition-transform duration-300 group-hover:scale-110 sm:-mt-8 sm:mb-4 sm:h-16 sm:w-16">
                                                <Icon className="h-6 w-6 sm:h-8 sm:w-8" />
                                            </div>

                                            <h3 className="mb-2 break-words text-lg font-bold text-slate-800 transition-colors group-hover:text-emerald-700 sm:text-xl">{group.name}</h3>

                                            <div className="space-y-3">
                                                <div className="flex items-center gap-2 text-sm text-slate-500 bg-slate-50 p-2 rounded-lg border border-slate-100">
                                                    <Calendar className="w-4 h-4 text-emerald-500" />
                                                    <span className="font-medium">Iniciado:</span> {date}
                                                </div>
                                            </div>

                                            <div className="mt-4 flex items-center justify-between border-t border-slate-50 pt-3 text-sm font-bold text-emerald-600 sm:mt-6 sm:pt-4">
                                                <span>Entrar al Grupo</span>
                                                <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center group-hover:bg-emerald-600 group-hover:text-white transition-all">
                                                    <ExternalLink className="w-4 h-4" />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </Link>
                            );
                        })
                    )}
                </div>
            </section>
        </div>
    );
}
