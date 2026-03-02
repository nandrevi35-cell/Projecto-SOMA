"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Users, Calendar, PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck, Check } from 'lucide-react';
import { useTime } from '@/context/TimeContext';

const ICON_MAP: any = {
    PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck
};

interface Member {
    id: string;
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    cedula: string;
    email: string;
    telefono?: string;
    whatsapp_verified?: boolean;
    is_active?: boolean;
    fecha_nacimiento?: string;
    created_at: string;
}

interface GroupDetails {
    id: string;
    name: string;
    icon: string;
    slug: string;
    created_at: string;
    member_count: number;
    members: Member[];
    modules_config?: {
    };
}

export default function UserGroupDetailPage() {
    const params = useParams();
    const { currentTime } = useTime();
    const [group, setGroup] = useState<GroupDetails | null>(null);
    const [loading, setLoading] = useState(true);
    const [userId, setUserId] = useState<string | null>(null);

    useEffect(() => {
        // Get user from localStorage
        const storedUser = localStorage.getItem('soma_user');
        if (storedUser) {
            const userData = JSON.parse(storedUser);
            setUserId(userData.id);
        }
    }, []);

    useEffect(() => {
        if (params.slug) {
            fetchGroupDetails();
        }
    }, [params.slug]);


    const fetchGroupDetails = async () => {
        try {
            const res = await fetch(`/api/admin/groups/${params.slug}`);
            if (res.ok) {
                const data = await res.json();
                setGroup(data);
            }
        } catch (error) {
            console.error('Error fetching group:', error);
        } finally {
            setLoading(false);
        }
    };

    const getAvatarColor = (firstName: string, lastName: string) => {
        const name = `${firstName || ''}${lastName || ''}`;
        const colors = [
            'bg-emerald-100 text-emerald-700 border-emerald-200',
            'bg-blue-100 text-blue-700 border-blue-200',
            'bg-violet-100 text-violet-700 border-violet-200',
            'bg-amber-100 text-amber-700 border-amber-200',
            'bg-rose-100 text-rose-700 border-rose-200',
            'bg-cyan-100 text-cyan-700 border-cyan-200',
            'bg-indigo-100 text-indigo-700 border-indigo-200',
            'bg-fuchsia-100 text-fuchsia-700 border-fuchsia-200'
        ];
        let hash = 0;
        for (let i = 0; i < name.length; i++) {
            hash = name.charCodeAt(i) + ((hash << 5) - hash);
        }
        return colors[Math.abs(hash) % colors.length];
    };

    if (loading) return <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center text-slate-400">Cargando...</div>;
    if (!group) return <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center text-slate-400">Grupo no encontrado</div>;

    const IconComponent = ICON_MAP[group.icon || 'PiggyBank'] || PiggyBank;

    return (

        <div className="p-4 md:p-8 max-w-[1200px] mx-auto">
            {/* Header / Back - Hidden on mobile (mobile header has this) */}
            <Link
                href="/dashboard"
                className="hidden md:flex items-center gap-2 text-slate-500 hover:text-emerald-700 mb-6 transition-colors font-semibold group w-fit"
            >
                <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center group-hover:bg-emerald-100 transition-colors">
                    <ArrowLeft className="w-4 h-4" />
                </div>
                Volver a mi Dashboard
            </Link>

            {/* Banner Card - Responsive */}
            <div className="bg-gradient-to-br from-[#047857] to-[#059669] rounded-2xl md:rounded-3xl p-4 md:p-8 border border-emerald-600/20 shadow-xl mb-6 md:mb-8 relative overflow-hidden">
                {/* Decoration Bg */}
                <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full blur-3xl pointer-events-none transform translate-x-1/3 -translate-y-1/3" />

                <div className="flex items-center gap-4 md:gap-6 relative z-10">
                    <div className="w-14 h-14 md:w-20 md:h-20 rounded-xl md:rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 text-white flex items-center justify-center shadow-lg shrink-0">
                        <IconComponent className="w-7 h-7 md:w-10 md:h-10" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <h1 className="text-xl md:text-3xl font-bold text-white mb-2 tracking-tight truncate">{group.name}</h1>
                        <div className="flex flex-wrap items-center gap-2 text-emerald-100 text-xs md:text-sm font-medium">
                            <div className="flex items-center gap-1.5 px-2 md:px-3 py-1 bg-white/10 rounded-full border border-white/10 backdrop-blur-sm">
                                <Calendar className="w-3 h-3 md:w-4 md:h-4" />
                                <span className="hidden sm:inline">Creado:</span> {new Date(group.created_at).toLocaleDateString()}
                            </div>
                            <div className="flex items-center gap-1.5 px-2 md:px-3 py-1 bg-white/10 rounded-full border border-white/10 backdrop-blur-sm">
                                <Users className="w-3 h-3 md:w-4 md:h-4" />
                                {group.member_count} <span className="hidden sm:inline">Miembros</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Members List */}
            <h2 className="text-lg md:text-xl font-bold text-slate-800 mb-4 px-1">Participantes</h2>

            {/* Desktop Table View */}
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead className="bg-[#f8fafc] border-b border-slate-200">
                            <tr>
                                <th className="p-4 text-sm font-semibold text-slate-600">Usuario</th>
                                <th className="p-4 text-sm font-semibold text-slate-600">Estado</th>
                                <th className="p-4 text-sm font-semibold text-slate-600">Desde</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {group.members.length === 0 ? (
                                <tr>
                                    <td colSpan={3} className="p-8 text-center text-slate-400">
                                        No hay miembros en este grupo aún.
                                    </td>
                                </tr>
                            ) : (
                                group.members.map((member) => (
                                    <tr key={member.id} className="hover:bg-slate-50 transition-colors">
                                        <td className="p-4">
                                            <div className="flex items-center gap-3">
                                                <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm shrink-0 shadow-sm ${getAvatarColor(member.first_name, member.last_name)}`}>
                                                    {member.first_name[0]}{member.last_name[0]}
                                                </div>
                                                <span className="font-semibold text-slate-900">
                                                    {member.last_name} {member.second_last_name || ''} {member.first_name} {member.middle_name || ''}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="p-4">
                                            {member.is_active ?
                                                <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold">Activo</span> :
                                                <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 w-fit"><ShieldCheck className="w-3 h-3" /> Pendiente</span>
                                            }
                                        </td>
                                        <td className="p-4 text-sm text-slate-500">
                                            {new Date(member.created_at).toLocaleDateString()}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Mobile Card View */}
            <div className="md:hidden space-y-3">
                {group.members.length === 0 ? (
                    <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-slate-400">
                        No hay miembros en este grupo aún.
                    </div>
                ) : (
                    group.members.map((member) => (
                        <div key={member.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
                            <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm shrink-0 shadow-sm ${getAvatarColor(member.first_name, member.last_name)}`}>
                                    {member.first_name[0]}{member.last_name[0]}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="font-semibold text-slate-900 text-sm">
                                        {member.last_name} {member.second_last_name || ''} {member.first_name} {member.middle_name || ''}
                                    </p>
                                    <div className="flex items-center gap-2 mt-1">
                                        {member.is_active ?
                                            <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full text-[10px] font-bold">Activo</span> :
                                            <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] font-bold">Pendiente</span>
                                        }
                                        <span className="text-xs text-slate-400">{new Date(member.created_at).toLocaleDateString()}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
