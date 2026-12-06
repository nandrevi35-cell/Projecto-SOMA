"use client";

import React from 'react';
import { useParams } from 'next/navigation';
import { Users } from 'lucide-react';
import { formatMemberName } from '@/lib/memberName';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';
import GroupRules from '@/components/user/panel/GroupRules';
import { PanelLoading } from '@/components/user/panel/ui';
import { useCachedResource } from '@/lib/memoryCache';

interface Member {
    id: string;
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    is_active?: boolean;
    status?: string;
    created_at: string;
}

interface GroupDetails {
    id: string;
    name: string;
    member_count: number;
    members: Member[];
    cycle_year?: number;
    failed_months_limit?: number;
    modules_config?: unknown;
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
    // Caché en memoria (lib/memoryCache.ts): volver a Grupo no vuelve a mostrar la carga.
    const view = useCachedResource<GroupDetails | null>(params.slug ? `member-view:${params.slug}` : null, async () => {
        const res = await fetch(`/api/user/groups/${params.slug}/member-view`, { cache: 'no-store' });
        return res.ok ? ((await res.json()) as GroupDetails) : null;
    });
    const group = view.data ?? null;
    const loading = view.loading;

    if (loading) return <PanelLoading label="Cargando el grupo…" />;
    if (!group) return <div className="min-h-screen flex items-center justify-center text-slate-400">Grupo no encontrado</div>;

    return (
        <div className="screen-enter p-4 md:p-8 max-w-3xl mx-auto space-y-4">
            <header className="px-1">
                <h1 className="text-xl md:text-3xl font-black text-slate-900 tracking-tight">{group.name}</h1>
                <p className="text-sm text-slate-500 mt-0.5">Cómo funciona el grupo y quiénes lo forman.</p>
            </header>

            {/* Las reglas explican cada cargo y cada multa que el socio ve en Pagos. */}
            <GroupRules config={group.modules_config} cycleYear={group.cycle_year} failedMonthsLimit={Number(group.failed_months_limit ?? 0)} />

            <div className="flex items-center gap-2 px-1 pt-2 text-sm font-black uppercase tracking-wide text-slate-500">
                <Users className="w-4 h-4 text-emerald-600" aria-hidden="true" /> {group.member_count} miembros
            </div>

            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                            <th className="p-4 text-sm font-semibold text-slate-600">Usuario</th>
                            <th className="p-4 text-sm font-semibold text-slate-600">Estado en grupo</th>
                            <th className="p-4 text-sm font-semibold text-slate-600">Desde</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {group.members.map((m) => (
                            <tr key={m.id} className={`transition-colors ${m.status === 'suspended' ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-slate-50'}`}>
                                <td className="p-4">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm shrink-0 shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                                            {m.first_name[0]}{m.last_name[0]}
                                        </div>
                                        <span className="font-semibold text-slate-900 capitalize">
                                            {formatMemberName(m).toLowerCase()}
                                        </span>
                                    </div>
                                </td>
                                <td className="p-4">
                                    <MemberStatusBadge status={m.status} isActive={m.is_active} />
                                </td>
                                <td className="p-4 text-sm text-slate-500">{new Date(m.created_at).toLocaleDateString()}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="md:hidden space-y-3">
                {group.members.map((m) => (
                    <div key={m.id} className={`rounded-xl border p-4 shadow-sm flex items-center gap-3 ${m.status === 'suspended' ? 'border-rose-200 bg-rose-50/50' : 'border-slate-200 bg-white'}`}>
                        <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm shrink-0 shadow-sm ${getAvatarColor(m.first_name, m.last_name)}`}>
                            {m.first_name[0]}{m.last_name[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="font-semibold text-slate-900 text-sm capitalize">
                                {formatMemberName(m).toLowerCase()}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                                <MemberStatusBadge status={m.status} isActive={m.is_active} />
                                <span className="text-xs text-slate-400">{new Date(m.created_at).toLocaleDateString()}</span>
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
