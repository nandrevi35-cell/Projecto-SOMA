"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck, ExternalLink, Calendar, Users } from 'lucide-react';
import { useTime } from '@/context/TimeContext';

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
        <div className="p-4 md:p-8 max-w-[1200px] mx-auto min-h-screen space-y-6 md:space-y-8">
            <header className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold text-slate-900">Hola, {user?.first_name} 👋</h1>
                    <p className="text-slate-500 mt-1 font-medium">Bienvenido a tu panel financiero.</p>
                </div>
                <div className="hidden md:flex items-center gap-3 bg-white px-4 py-2 rounded-2xl border border-slate-200 shadow-sm text-sm text-slate-600 font-medium">
                    <Calendar className="w-4 h-4 text-emerald-600" />
                    <span>{new Date().toLocaleDateString('es-ES', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                </div>
            </header>

            {/* Quick Stats Row - Hidden on mobile */}
            <div className="hidden md:grid grid-cols-1 md:grid-cols-3 gap-6">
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
                <div className="md:col-span-2 bg-gradient-to-r from-emerald-50 to-teal-50 p-6 rounded-3xl border border-emerald-100 flex items-center gap-4 relative overflow-hidden">
                    <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-emerald-600 shadow-sm shrink-0">
                        <PiggyBank className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-sm text-emerald-800 font-bold">Entra a un grupo para ver tu detalle</p>
                        <p className="text-xs text-emerald-700/70 font-medium mt-0.5">Tu ahorro, deudas, préstamos y el estado de cada aporte están dentro de cada grupo.</p>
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

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {groups.length === 0 ? (
                        <div className="col-span-full py-16 text-center bg-white rounded-3xl border border-slate-100 shadow-sm">
                            <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-6">
                                <Building2 className="w-8 h-8 text-slate-300" />
                            </div>
                            <h3 className="text-lg font-bold text-slate-700">No perteneces a ningún grupo</h3>
                            <p className="text-slate-400 max-w-sm mx-auto mt-2 mb-6">Pide a un administrador que te agregue a un Grupo de Ahorro para comenzar a gestionar tus finanzas.</p>
                        </div>
                    ) : (
                        groups.map((group) => {
                            const Icon = ICON_MAP[group.icon || 'PiggyBank'] || PiggyBank;
                            const date = new Date(group.created_at).toLocaleDateString();

                            return (
                                <Link href={`/groups/${group.slug}`} key={group.id} className="block group relative transform hover:-translate-y-1 transition-all duration-300">
                                    <div className="h-full bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-xl hover:border-emerald-500/30 transition-all relative">
                                        {/* Card Header Background */}
                                        <div className="h-24 bg-gradient-to-r from-emerald-600 to-teal-500 relative overflow-hidden">
                                            <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
                                            <div className="absolute right-4 top-4 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold text-white flex items-center gap-1">
                                                <Users className="w-3 h-3" /> {group.member_count}
                                            </div>
                                        </div>

                                        {/* Content */}
                                        <div className="p-6 pt-0 relative">
                                            {/* Floating Icon */}
                                            <div className="w-16 h-16 bg-white rounded-2xl shadow-lg flex items-center justify-center text-emerald-600 -mt-8 mb-4 border-2 border-slate-50 group-hover:scale-110 transition-transform duration-300">
                                                <Icon className="w-8 h-8" />
                                            </div>

                                            <h3 className="text-xl font-bold text-slate-800 mb-2 group-hover:text-emerald-700 transition-colors">{group.name}</h3>

                                            <div className="space-y-3">
                                                <div className="flex items-center gap-2 text-sm text-slate-500 bg-slate-50 p-2 rounded-lg border border-slate-100">
                                                    <Calendar className="w-4 h-4 text-emerald-500" />
                                                    <span className="font-medium">Iniciado:</span> {date}
                                                </div>
                                            </div>

                                            <div className="mt-6 pt-4 border-t border-slate-50 flex items-center justify-between text-emerald-600 font-bold text-sm">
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
