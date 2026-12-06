"use client";

import { useParams } from 'next/navigation';
import { Users } from 'lucide-react';
import { formatMemberName } from '@/lib/memberName';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';
import GroupRules, { FineCurveCard } from '@/components/user/panel/GroupRules';
import { Card, Eyebrow, Hero, PanelLoading, textOn } from '@/components/user/panel/ui';
import { useMemberFinance } from '../useMemberFinance';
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

// Avatares con la paleta de conceptos (determinista por persona).
const AVATAR = ['#2E7D4F', '#9A6FC0', '#2F5FA8', '#B8892B', '#0F8FA6', '#A3466E'];
const avatarColor = (firstName: string, lastName: string) => {
    const name = `${firstName || ''}${lastName || ''}`;
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return AVATAR[Math.abs(hash) % AVATAR.length];
};
const initials = (m: Member) => `${m.last_name?.[0] ?? ''}${m.first_name?.[0] ?? ''}`.toUpperCase();
const DATE = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric', month: 'short', year: 'numeric' });

export default function UserGroupMembersPage() {
    const params = useParams();
    // Caché en memoria (lib/memoryCache.ts): volver a Grupo no vuelve a mostrar la carga.
    const view = useCachedResource<GroupDetails | null>(params.slug ? `member-view:${params.slug}` : null, async () => {
        const res = await fetch(`/api/user/groups/${params.slug}/member-view`, { cache: 'no-store' });
        return res.ok ? ((await res.json()) as GroupDetails) : null;
    });
    // La marca «hoy» de la curva de multa sale de los cargos del socio (misma caché que Inicio).
    const finance = useMemberFinance();
    const group = view.data ?? null;
    const loading = view.loading;

    if (loading) return <PanelLoading label="Cargando el grupo…" />;
    if (!group) return <div className="flex min-h-screen items-center justify-center text-[#4B5A50]">Grupo no encontrado</div>;

    const overdueFee = finance.charges
        .filter((c) => c.type === 'fee' && c.liveStatus === 'overdue')
        .sort((a, b) => b.daysOverdue - a.daysOverdue)[0];
    const shown = group.members.slice(0, 5);
    const rest = group.member_count - shown.length;

    return (
        <div className="screen-enter mx-auto max-w-3xl space-y-3 p-4 md:space-y-4 md:p-8">
            <Hero>
                <p className="text-[11.5px] font-bold uppercase tracking-[0.1em] text-[#C9A24A]">{group.cycle_year ? `Ciclo ${group.cycle_year} · enero a diciembre` : 'Tu grupo'}</p>
                <h1 className="mt-1.5 font-display text-[26px] font-extrabold leading-tight tracking-tight md:text-3xl">{group.name}</h1>
                <div className="mt-3.5 flex items-center">
                    {shown.map((m, i) => {
                        const color = avatarColor(m.first_name, m.last_name);
                        return (
                            <span key={m.id} aria-hidden="true" className={`flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#1E4D2B] text-[11px] font-extrabold ${i ? '-ml-2' : ''}`} style={{ background: color, color: textOn(color) }}>
                                {initials(m)}
                            </span>
                        );
                    })}
                    {rest > 0 && <span aria-hidden="true" className="-ml-2 flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#1E4D2B] bg-[#F6F5F0] text-[11px] font-extrabold text-[#1E4D2B]">+{rest}</span>}
                    <span className="ml-2.5 text-[13px] text-[#CFE0D2]">{group.member_count} {group.member_count === 1 ? 'socio' : 'socios'}</span>
                </div>
            </Hero>

            {/* Las reglas explican cada cargo y cada multa que el socio ve en Pagos. */}
            <GroupRules config={group.modules_config} cycleYear={group.cycle_year} failedMonthsLimit={Number(group.failed_months_limit ?? 0)} />

            <FineCurveCard config={group.modules_config} todayDays={overdueFee?.daysOverdue} />

            <Card className="!py-2">
                <div className="flex items-center gap-2 pt-2">
                    <Users className="h-4 w-4 text-[#1E4D2B]" aria-hidden="true" />
                    <Eyebrow>{group.member_count} {group.member_count === 1 ? 'socio' : 'socios'}</Eyebrow>
                </div>
                <ul className="divide-y divide-[#EFEDE6]">
                    {group.members.map((m) => {
                        const color = avatarColor(m.first_name, m.last_name);
                        return (
                            <li key={m.id} className="flex items-center gap-3 py-3">
                                <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-extrabold" style={{ background: color, color: textOn(color) }}>{initials(m)}</span>
                                <div className="min-w-0 flex-1">
                                    <p className="text-[14.5px] font-semibold capitalize text-[#13251A]">{formatMemberName(m).toLowerCase()}</p>
                                    <p className="text-xs text-[#4B5A50]">Desde el {DATE.format(new Date(m.created_at))}</p>
                                </div>
                                {(m.status === 'suspended' || m.status === 'settled' || m.is_active === false) && <MemberStatusBadge status={m.status} isActive={m.is_active} />}
                            </li>
                        );
                    })}
                </ul>
            </Card>
        </div>
    );
}
