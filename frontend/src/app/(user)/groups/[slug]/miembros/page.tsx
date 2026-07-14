"use client";

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { Users, ShieldCheck } from 'lucide-react';

interface Member {
    id: string;
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    is_active?: boolean;
    created_at: string;
}

interface GroupDetails {
    id: string;
    name: string;
    member_count: number;
    members: Member[];
}

const getAvatarColor = (firstName: string, lastName: string) => {
    const name = `${firstName || ''}${lastName || ''}`;
    const colors = [
        'bg-emerald-100 text-emerald-700 border-emerald-200', 'bg-blue-100 text-blue-700 border-blue-200',
        'bg-violet-100 text-violet-700 border-violet-200', 'bg-amber-100 text-amber-700 border-amber-200',
        'bg-rose-100 text-rose-700 border-rose-200', 'bg-cyan-100 text-cyan-700 border-cyan-200',
        'bg-indigo-100 text-indigo-700 border-indigo-200', 'bg-fuchsia-100 text-fuchsia-700 border-fuchsia-200',
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
};

export default function UserGroupMembersPage() {
    const params = useParams();
    const [group, setGroup] = useState<GroupDetails | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!params.slug) return;
        (async () => {
            try {
                const res = await fetch(`/api/user/groups/${params.slug}/member-view`);
                if (res.ok) setGroup(await res.json());
            } finally {
                setLoading(false);
            }
        })();
    }, [params.slug]);

    if (loading) return <div className="min-h-screen flex items-center justify-center text-slate-400">Cargando…</div>;
    if (!group) return <div className="min-h-screen flex items-center justify-center text-slate-400">Grupo no encontrado</div>;

    return (
        <div className="p-4 md:p-8 max-w-[1200px] mx-auto">
            <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
                <div>
                    <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">Participantes</h1>
                    <p className="text-slate-500 font-semibold mt-1">Miembros de {group.name}</p>
                </div>
                <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-2xl border border-slate-200 shadow-sm text-sm font-bold text-slate-600">
                    <Users className="w-4 h-4 text-emerald-600" /> {group.member_count} miembros
                </div>
            </div>

            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                            <th className="p-4 text-sm font-semibold text-slate-600">Usuario</th>
                            <th className="p-4 text-sm font-semibold text-slate-600">Estado</th>
                            <th className="p-4 text-sm font-semibold text-slate-600">Desde</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {group.members.map((m) => (
                            <tr key={m.id} className="hover:bg-slate-50 transition-colors">
                                <td className="p-4">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm shrink-0 shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                                            {m.first_name[0]}{m.last_name[0]}
                                        </div>
                                        <span className="font-semibold text-slate-900 capitalize">
                                            {`${m.last_name} ${m.second_last_name || ''} ${m.first_name} ${m.middle_name || ''}`.toLowerCase().trim()}
                                        </span>
                                    </div>
                                </td>
                                <td className="p-4">
                                    {m.is_active
                                        ? <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold">Activo</span>
                                        : <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1"><ShieldCheck className="w-3 h-3" /> Pendiente</span>}
                                </td>
                                <td className="p-4 text-sm text-slate-500">{new Date(m.created_at).toLocaleDateString()}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="md:hidden space-y-3">
                {group.members.map((m) => (
                    <div key={m.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm shrink-0 shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                            {m.first_name[0]}{m.last_name[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="font-semibold text-slate-900 text-sm capitalize">
                                {`${m.last_name} ${m.second_last_name || ''} ${m.first_name} ${m.middle_name || ''}`.toLowerCase().trim()}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                                {m.is_active
                                    ? <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full text-[10px] font-bold">Activo</span>
                                    : <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] font-bold">Pendiente</span>}
                                <span className="text-xs text-slate-400">{new Date(m.created_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
