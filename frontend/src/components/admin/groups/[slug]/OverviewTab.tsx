import React, { useState } from 'react';
import { ChevronDown, CopyPlus, PiggyBank, Calendar, Users, UserPlus, Trash2, ShieldCheck, UserCog, Edit2, Phone, Activity, Settings, UserMinus, Bell, Search, Shield, Loader2 } from 'lucide-react';
import { GroupDetails, Member } from '@/app/admin/groups/[slug]/types';
import { ICON_MAP } from '@/app/admin/groups/[slug]/constants';
import AssignFamilyHeadModal from './AssignFamilyHeadModal';
import MemberEditModal from './MemberEditModal';
import { formatMemberName } from '@/lib/memberName';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';
import { RecipientsModal } from './NotificationsPanel';
import SomaMemberCard from './SomaMemberCard';
import GroupAdminBanner from './GroupAdminBanner';
import ExtraAccountNameDialog from './ExtraAccountNameDialog';
import { useAdminAccess } from '@/context/AdminAccessContext';
import { extraAccountOwner, extraAccountShortName, nestUnderOwner, shortNameInitials } from '@/lib/extraAccountOrder';
import { toast } from 'sonner';
import { somaConfirm } from '@/components/ui/SomaDialog';
import { apiErrorMessage } from '@/lib/apiPayloads';

interface OverviewTabProps {
    group: GroupDetails;
    setShowAddModal: (show: boolean) => void;
    setMemberToRemove: (member: Member | null) => void;
    getAvatarColor: (firstName: string, lastName: string) => string;
    calculateAge: (dateString?: string) => number | null;
    onAssignFamilyHead: (memberId: string, headId: string | null) => Promise<any>;
    onUpdateMember: (userId: string, memberData: any) => Promise<void>;
    onManageMemberStatus: (memberId: string) => void;
    onOpenMemberReport: (memberId: string) => void;
    onSetNotificationMode: (memberId: string, mode: 'own' | 'head_only' | 'both') => Promise<any>;
    onSetGroupAdmin: (memberId: string, isGroupAdmin: boolean) => Promise<any>;
    notificationsEnabled: boolean;
    onRefresh?: () => void;
    /** Se creó una cuenta adicional: ofrecerle las cuotas del grupo, como a un socio nuevo. */
    onExtraAccountCreated?: (userId: string) => void;
}

export default function OverviewTab({
    group,
    setShowAddModal,
    setMemberToRemove,
    getAvatarColor,
    calculateAge,
    onAssignFamilyHead,
    onUpdateMember,
    onManageMemberStatus,
    onOpenMemberReport,
    onSetNotificationMode,
    onSetGroupAdmin,
    notificationsEnabled,
    onRefresh,
    onExtraAccountCreated,
}: OverviewTabProps) {
    const IconComponent = ICON_MAP[group.icon || 'PiggyBank'] || PiggyBank;
    // Agregar, quitar o editar socios es del administrador de SOMA (docs/admin-de-grupo.md).
    const canManage = useAdminAccess().manageMembers;
    const [assigningMember, setAssigningMember] = useState<Member | null>(null);
    const [editingMember, setEditingMember] = useState<Member | null>(null);
    const [notificationMember, setNotificationMember] = useState<Member | null>(null);
    const [showSuspendedOnly, setShowSuspendedOnly] = useState(false);
    const [search, setSearch] = useState('');
    const [openMemberId, setOpenMemberId] = useState<string | null>(null);
    const [creatingExtra, setCreatingExtra] = useState<string | null>(null);
    // Diálogo de nombre: abrir una cuenta adicional para `member`, o renombrar `member` si ya es una.
    const [nameDialog, setNameDialog] = useState<{ member: Member; rename: boolean } | null>(null);
    // Cuenta adicional (docs/cuenta-adicional.md): una cuenta más para la misma persona, sin
    // registro. Sus avisos le llegan al socio y él la ve desde su propio panel.
    const saveExtraAccountName = async (name: string) => {
        if (!nameDialog) return;
        const { member, rename } = nameDialog;
        setCreatingExtra(member.id);
        try {
            const url = rename
                ? `/api/admin/groups/${encodeURIComponent(group.slug)}/extra-accounts/${encodeURIComponent(member.id)}`
                : `/api/admin/groups/${encodeURIComponent(group.slug)}/members/${encodeURIComponent(member.id)}/extra-account`;
            const res = await fetch(url, { method: rename ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
            const body = await res.json().catch(() => null) as { userId?: string; fullName?: string } | null;
            if (!res.ok || !body?.userId) throw new Error(apiErrorMessage(body, rename ? 'No se pudo cambiar el nombre' : 'No se pudo abrir la cuenta adicional'));
            toast.success(rename ? `Nombre guardado: ${body.fullName ?? ''}` : `Cuenta abierta: ${body.fullName ?? 'cuenta adicional'}`);
            setNameDialog(null);
            onRefresh?.();
            if (!rename) onExtraAccountCreated?.(body.userId);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar la cuenta adicional');
        } finally {
            setCreatingExtra(null);
        }
    };
    const createExtraAccount = (member: Member) => setNameDialog({ member, rename: false });
    const renameExtraAccount = (member: Member) => setNameDialog({ member, rename: true });
    const regular = (member: Member) => !member.is_soma && !member.is_extra_account;
    // Administrador del grupo (docs/admin-de-grupo.md): la marca se ve en la fila y el
    // administrador de SOMA la pone o la quita desde Acciones.
    const [savingAdminId, setSavingAdminId] = useState<string | null>(null);
    const toggleGroupAdmin = async (member: Member) => {
        const memberId = member.user_id || member.id;
        const name = formatMemberName(member);
        const ok = await somaConfirm(member.is_group_admin
            ? { title: '¿Quitarle la administración del grupo?', message: `${name} deja de ver el panel de este grupo.`, confirmText: 'Sí, quitar', danger: true }
            : { title: '¿Hacerlo administrador del grupo?', message: `${name} verá todo este grupo (socios, Caja, préstamos y reportes) y podrá registrar pagos y aprobar préstamos. La configuración y el reloj solo los verá.`, confirmText: 'Sí, hacerlo admin' });
        if (!ok) return;
        setSavingAdminId(memberId);
        try {
            const result = await onSetGroupAdmin(memberId, !member.is_group_admin) as { success?: boolean } | undefined;
            if (result?.success) toast.success(member.is_group_admin ? `${name} ya no administra el grupo` : `${name} ahora administra el grupo`);
        } finally {
            setSavingAdminId(null);
        }
    };
    const AdminChip = ({ member }: { member: Member }) => member.is_group_admin ? (
        <span title="Administra este grupo: ve su panel desde «Mis grupos»" className="inline-flex w-fit items-center gap-1 rounded-full bg-[#1E4D2B] px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-[#F3E6C4]">
            <Shield className="h-3 w-3 text-[#C9A24A]" aria-hidden="true" /> Admin
        </span>
    ) : null;
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const suspendedCount = group.members.filter(member => member.status === 'suspended').length;
    const filteredMembers = group.members.filter(member => (!showSuspendedOnly || member.status === 'suspended') && normalize(`${formatMemberName(member)} ${member.cedula} ${member.telefono || ''}`).includes(normalize(search.trim())));
    // Cada cuenta adicional va justo debajo de la persona a la que pertenece.
    const visibleMembers = nestUnderOwner(filteredMembers, (member) => member.id, extraAccountOwner);
    const ownerVisible = (member: Member) => !!member.is_extra_account && visibleMembers.some((m) => m.id === member.family_head_id);
    // Debajo de su dueño, la cuenta adicional muestra solo su nombre: la línea que la une ya dice de quién es.
    const displayName = (member: Member) => (ownerVisible(member) ? extraAccountShortName(member.first_name) : formatMemberName(member));
    const initials = (member: Member) => (ownerVisible(member) ? shortNameInitials(extraAccountShortName(member.first_name)) : `${member.first_name[0]}${member.last_name[0]}`);

    return (
        <>
        <GroupAdminBanner />
            {/* Celular: el nombre del grupo ya está en la barra superior; aquí solo conteo + acción. */}
            <div className="mb-3 flex items-center gap-2 lg:hidden">
                <p className="min-w-0 flex-1 text-sm font-semibold text-slate-600">
                    <span className="font-black text-slate-900">{group.member_count}</span> miembros
                </p>
                {suspendedCount > 0 && (
                    <button type="button" onClick={() => setShowSuspendedOnly(value => !value)} aria-pressed={showSuspendedOnly} className={`min-h-11 rounded-xl border px-3 text-sm font-bold ${showSuspendedOnly ? 'border-rose-300 bg-rose-100 text-rose-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
                        {showSuspendedOnly ? 'Ver todos' : `${suspendedCount} suspendido${suspendedCount === 1 ? '' : 's'}`}
                    </button>
                )}
{canManage && (<button type="button" onClick={() => setShowAddModal(true)} className="flex min-h-11 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-black text-white active:scale-95">
                    <UserPlus className="h-4 w-4" aria-hidden="true" /> Agregar
                </button>)}
            </div>

            {/* Banner Card */}
            <div className="relative mb-5 hidden sm:mb-8 flex-col gap-5 overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 lg:flex lg:flex-row lg:items-center lg:justify-between">
                {/* Decoration Bg */}
                <div className="absolute -right-10 -top-10 w-64 h-64 bg-emerald-50 rounded-full blur-3xl opacity-50 pointer-events-none" />

                <div className="relative z-10 flex min-w-0 items-start gap-4 sm:items-center sm:gap-6">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 shadow-inner sm:h-20 sm:w-20">
                        <IconComponent className="w-10 h-10" />
                    </div>
                    <div>
                        <h1 className="mb-2 break-words text-2xl font-black tracking-tighter text-slate-900 sm:text-3xl">{group.name}</h1>
                        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500 sm:gap-4">
                            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-slate-50 rounded-full border border-slate-100">
                                <Calendar className="w-4 h-4" />
                                Creado: {new Date(group.created_at).toLocaleDateString()}
                            </div>
                            <div className="flex items-center gap-1.5 px-2 py-1 text-xs sm:text-sm bg-slate-50 rounded-full border border-slate-100">
                                <Users className="w-4 h-4" />
                                {group.member_count} Miembros
                            </div>
                            {suspendedCount > 0 && (
                                <button type="button" onClick={() => setShowSuspendedOnly(value => !value)} aria-pressed={showSuspendedOnly} className="flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2 py-1 text-xs sm:text-sm font-bold text-rose-700 hover:bg-rose-100">
                                    {suspendedCount} suspendido{suspendedCount === 1 ? '' : 's'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Actions */}
                {canManage && <div className="relative z-10">
                    <button
                        onClick={() => setShowAddModal(true)}
                        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-6 py-3 font-black text-white shadow-xl shadow-slate-900/20 transition-all hover:bg-black active:scale-95 sm:w-auto"
                    >
                        <UserPlus className="w-5 h-5" />
                        <span>Agregar Miembros</span>
                    </button>
                </div>}
            </div>

            <div className="mb-6 hidden flex-wrap items-center justify-between gap-3 px-1 lg:flex">
                <h2 className="text-2xl font-black text-slate-800 tracking-tighter">Participantes</h2>
                {suspendedCount > 0 && <button type="button" onClick={() => setShowSuspendedOnly(value => !value)} aria-pressed={showSuspendedOnly} className={`rounded-xl px-3 py-2 text-sm font-bold ${showSuspendedOnly ? 'bg-rose-100 text-rose-800' : 'bg-white text-slate-600 hover:bg-rose-50'}`}>{showSuspendedOnly ? 'Mostrar todos' : 'Ver suspendidos'}</button>}
            </div>
            {canManage && <SomaMemberCard groupId={group.id} members={group.members} onChanged={() => onRefresh?.()} />}
            <label className="mb-4 flex min-h-12 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 text-slate-500">
                <Search className="h-5 w-5 shrink-0" aria-hidden="true" /><input aria-label="Buscar miembro" placeholder="Nombre, cédula o teléfono" value={search} onChange={event => setSearch(event.target.value)} className="min-w-0 flex-1 bg-transparent py-3 text-base text-slate-900 outline-none" />
            </label>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="divide-y divide-slate-100 lg:hidden">
                    {visibleMembers.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No hay miembros para mostrar.</p>}
                    {visibleMembers.map(member => (
                        <article key={member.id} className={`border-l-4 px-4 py-3 sm:p-5 ${member.status === 'suspended' ? 'border-rose-500 bg-rose-50/40' : 'border-transparent'} ${ownerVisible(member) ? '!border-t-0 bg-[#FBF7EC]/50 pl-10 sm:pl-14 relative before:absolute before:left-6 before:top-0 before:h-7 before:w-3 before:rounded-bl-lg before:border-b-2 before:border-l-2 before:border-[#C9A24A]/60 sm:before:left-9' : ''}`}>
                            <div className="flex min-w-0 items-center gap-3">
                                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-black text-white ${getAvatarColor(member.first_name, member.last_name)}`}>{initials(member)}</div>
                                <div className="min-w-0 flex-1"><button type="button" onClick={() => onOpenMemberReport(member.id)} className="block min-h-11 w-full break-words text-left text-base font-bold leading-snug text-slate-900 hover:text-emerald-700 hover:underline">{displayName(member)}</button><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="text-xs text-slate-500">{member.is_soma ? 'Socio ahorrador' : member.is_extra_account ? 'Cuenta adicional' : `Cédula ${member.cedula}`}</p><MemberStatusBadge status={member.status} isActive={member.is_active} /><AdminChip member={member} /></div>{member.family_head_id && !ownerVisible(member) && <p className="mt-1 text-xs text-slate-500">{member.is_soma ? 'Responsable' : member.is_extra_account ? 'Dueño' : 'Familia'}: {member.family_head_name}</p>}</div>
                                <button type="button" onClick={() => setOpenMemberId(id => id === member.id ? null : member.id)} aria-expanded={openMemberId === member.id} aria-controls={`member-tools-${member.id}`} aria-label={`Gestionar a ${formatMemberName(member)}`} className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${openMemberId === member.id ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-500'}`}>
                                    <ChevronDown className={`h-5 w-5 transition-transform ${openMemberId === member.id ? 'rotate-180' : ''}`} aria-hidden="true" />
                                </button>
                            </div>
                            {openMemberId === member.id && <div id={`member-tools-${member.id}`} className="mt-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
                            {member.is_soma
                                ? <p className="text-sm text-slate-600">Sus avisos le llegan a {member.family_head_name} ({member.family_head_phone || 'sin WhatsApp'}). El responsable se cambia en la tarjeta de SOMA.</p>
                                : member.is_extra_account
                                ? <p className="text-sm text-slate-600">Cuenta adicional de {member.family_head_name}: sus avisos le llegan a su WhatsApp ({member.family_head_phone || 'sin WhatsApp'}) y la ve desde su panel.</p>
                                : <div className="grid gap-1 text-sm text-slate-600"><p className="break-all">{member.email}</p><p>{member.telefono || 'Sin teléfono'}</p></div>}
                            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200 pt-3">
                                {canManage && regular(member) && <button onClick={() => setEditingMember(member)} className="min-h-11 rounded-xl bg-emerald-50 px-3 text-sm font-bold text-emerald-800">Editar</button>}
                                {canManage && regular(member) && <button onClick={() => setAssigningMember(member)} className="min-h-11 rounded-xl bg-white px-3 text-sm font-bold text-slate-700 ring-1 ring-slate-200">Familia</button>}
                                {canManage && member.is_extra_account && <button disabled={creatingExtra !== null} onClick={() => renameExtraAccount(member)} className="col-span-2 min-h-11 rounded-xl bg-[#FBF7EC] px-3 text-sm font-bold text-[#7A5B12] ring-1 ring-[#C9A24A]/40 disabled:opacity-60">Cambiar nombre</button>}
                                {canManage && regular(member) && <button disabled={creatingExtra !== null} onClick={() => createExtraAccount(member)} className="col-span-2 min-h-11 rounded-xl bg-[#FBF7EC] px-3 text-sm font-bold text-[#7A5B12] ring-1 ring-[#C9A24A]/40 disabled:opacity-60">{creatingExtra === member.id ? 'Abriendo cuenta…' : 'Cuenta adicional'}</button>}
                                {canManage && regular(member) && <button disabled={savingAdminId === (member.user_id || member.id)} onClick={() => toggleGroupAdmin(member)} className={`col-span-2 flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold disabled:opacity-60 ${member.is_group_admin ? 'bg-[#1E4D2B] text-[#F3E6C4]' : 'bg-white text-[#1E4D2B] ring-1 ring-[#1E4D2B]/25'}`}>{savingAdminId === (member.user_id || member.id) ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Shield className="h-4 w-4" aria-hidden="true" />}{member.is_group_admin ? 'Quitar de administrador' : 'Hacer administrador del grupo'}</button>}
                                <button onClick={() => onManageMemberStatus(member.id)} className="col-span-2 min-h-11 rounded-xl bg-rose-50 px-3 text-sm font-bold text-rose-700">Estado y suspensión</button>
                                {notificationsEnabled && canManage && regular(member) && <button onClick={() => setNotificationMember(member)} className="min-h-11 rounded-xl bg-violet-50 px-3 text-sm font-bold text-violet-700">Avisos</button>}
                                {canManage && <button onClick={() => setMemberToRemove(member)} className="min-h-11 rounded-xl bg-white px-3 text-sm font-bold text-rose-700 ring-1 ring-rose-200">Quitar</button>}
                            </div>
                            </div>}
                        </article>
                    ))}
                </div>
                <table className="hidden w-full border-collapse text-left lg:table">
                    <thead>
                        <tr className="bg-slate-50/50 border-y border-slate-100">
                            <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest">
                                <div className="flex items-center gap-2">
                                    <Users className="w-3.5 h-3.5" />
                                    Usuario
                                </div>
                            </th>
                            <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest">
                                <div className="flex items-center gap-2">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    Identificación
                                </div>
                            </th>
                            <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">
                                <div className="flex items-center justify-center gap-2">
                                    <Calendar className="w-3.5 h-3.5" />
                                    Edad
                                </div>
                            </th>
                            <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">
                                <div className="flex items-center justify-center gap-2">
                                    <Phone className="w-3.5 h-3.5" />
                                    Contacto
                                </div>
                            </th>
                            <th className="py-5 px-6 text-[11px] font-black text-slate-400 uppercase tracking-widest text-center">
                                <div className="flex items-center justify-center gap-2">
                                    <Activity className="w-3.5 h-3.5" />
                                    Estado en grupo
                                </div>
                            </th>
                            <th className="py-5 px-8 text-[11px] font-black text-slate-400 uppercase tracking-widest">
                                <div className="flex items-center justify-end gap-2">
                                    <Settings className="w-3.5 h-3.5" />
                                    Acciones
                                </div>
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {visibleMembers.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="p-8 text-center text-slate-400">
                                    No hay miembros para mostrar.
                                </td>
                            </tr>
                        ) : (
                            visibleMembers.map((member) => {
                                const age = calculateAge(member.fecha_nacimiento);
                                const dob = member.fecha_nacimiento
                                    ? new Date(member.fecha_nacimiento).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
                                    : 'N/A';

                                return (
                                    <tr key={member.id} className={`transition-colors group ${member.status === 'suspended' ? 'bg-rose-50/40 hover:bg-rose-50/70' : ownerVisible(member) ? 'bg-[#FBF7EC]/50 hover:bg-[#FBF7EC]' : 'hover:bg-slate-50'}`}>
                                        <td className={`py-6 px-6 ${ownerVisible(member) ? 'pl-16' : ''}`}>
                                            <div className={`flex items-center gap-4 ${ownerVisible(member) ? 'relative before:absolute before:-left-7 before:-top-10 before:h-16 before:w-5 before:rounded-bl-lg before:border-b-2 before:border-l-2 before:border-[#C9A24A]/60' : ''}`}>
                                                <div className={`w-12 h-12 rounded-2xl border-2 border-white flex items-center justify-center font-black text-sm shrink-0 shadow-sm ${getAvatarColor(member.first_name, member.last_name)} text-white`}>
                                                    {initials(member)}
                                                </div>
                                                <div>
                                                    <button type="button" onClick={() => onOpenMemberReport(member.id)} className="block whitespace-nowrap text-left font-bold text-slate-900 transition-colors hover:text-emerald-700 hover:underline">
                                                        {displayName(member)}
                                                    </button>
                                                    <div className="flex flex-col gap-0.5">
                                                        <AdminChip member={member} />
                                                        <div className="text-xs font-medium text-slate-500 mt-0.5">
                                                            Unido: {member.joined_at ? member.joined_at.slice(0, 10).split('-').reverse().join('/') : 'Sin fecha'}
                                                        </div>
                                                        {member.family_head_id && !ownerVisible(member) && (
                                                            <div className="text-[10px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded w-fit flex items-center gap-1 border border-slate-200 mt-0.5">
                                                                <Users className="w-2.5 h-2.5" />
                                                                {member.is_soma ? 'Responsable' : member.is_extra_account ? 'Dueño' : 'Fam'}: {member.family_head_name}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="py-6 px-6 text-slate-400 font-mono text-sm font-bold">{member.is_soma ? <span className="rounded-full bg-[#FBF7EC] px-2.5 py-1 font-sans text-xs text-[#8a6a22] ring-1 ring-[#C9A24A]/40">Socio ahorrador</span> : member.is_extra_account ? <span className="rounded-full bg-[#FBF7EC] px-2.5 py-1 font-sans text-xs text-[#8a6a22] ring-1 ring-[#C9A24A]/40">Cuenta adicional</span> : member.cedula}</td>
                                        <td className="py-6 px-8 text-center">
                                            {age !== null ? (
                                                <div className="inline-flex flex-col items-center">
                                                    <div className="font-black text-slate-700 text-sm whitespace-nowrap">{age} años</div>
                                                    <div className="text-[10px] font-bold text-slate-400 capitalize mt-1 whitespace-nowrap">{dob}</div>
                                                </div>
                                            ) : (
                                                <span className="text-slate-300">-</span>
                                            )}
                                        </td>
                                        <td className="py-6 px-6 text-center">
                                            {member.is_soma || member.is_extra_account ? <>
                                                <div className="text-sm font-bold text-slate-900">Avisos a {member.family_head_name}</div>
                                                <div className="text-xs font-bold text-slate-400 mt-1">{member.family_head_phone || 'Sin WhatsApp'}</div>
                                            </> : <>
                                                <div className="text-sm font-bold text-slate-900">{member.email}</div>
                                                <div className="text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-tighter">{member.telefono || 'Sin teléfono'}</div>
                                            </>}
                                        </td>
                                        <td className="py-6 px-6 text-center">
                                            <MemberStatusBadge status={member.status} isActive={member.is_active} />
                                        </td>
                                        <td className="py-6 px-8 text-right">
                                            <div className="flex items-center justify-end gap-3">
                                                {canManage && member.is_extra_account && <button
                                                    onClick={() => renameExtraAccount(member)}
                                                    disabled={creatingExtra !== null}
                                                    className="p-2.5 text-slate-400 hover:text-[#7A5B12] hover:bg-[#FBF7EC] rounded-xl transition-all hover:scale-110 active:scale-90 disabled:opacity-50"
                                                    title="Cambiar el nombre de la cuenta"
                                                    aria-label={`Cambiar el nombre de ${formatMemberName(member)}`}
                                                >
                                                    <Edit2 className="w-4.5 h-4.5" />
                                                </button>}
                                                {canManage && regular(member) && <button
                                                    onClick={() => createExtraAccount(member)}
                                                    disabled={creatingExtra !== null}
                                                    className="p-2.5 text-slate-400 hover:text-[#7A5B12] hover:bg-[#FBF7EC] rounded-xl transition-all hover:scale-110 active:scale-90 disabled:opacity-50"
                                                    title="Abrir cuenta adicional"
                                                    aria-label={`Abrir una cuenta adicional para ${formatMemberName(member)}`}
                                                >
                                                    <CopyPlus className="w-4.5 h-4.5" />
                                                </button>}
                                                {canManage && regular(member) && <><button
                                                    onClick={() => setEditingMember(member)}
                                                    className="p-2.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all hover:scale-110 active:scale-90"
                                                    title="Editar Miembro"
                                                >
                                                    <Edit2 className="w-4.5 h-4.5" />
                                                </button>
                                                <button
                                                    onClick={() => setAssigningMember(member)}
                                                    className={`p-2.5 rounded-xl transition-all hover:scale-110 active:scale-90 ${member.family_head_id ? 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100' : 'text-slate-400 hover:text-emerald-600 hover:bg-emerald-50'}`}
                                                    title="Asignar Familia"
                                                >
                                                    <UserCog className="w-4.5 h-4.5" />
                                                </button></>}
                                                {canManage && regular(member) && <button
                                                    onClick={() => toggleGroupAdmin(member)}
                                                    disabled={savingAdminId === (member.user_id || member.id)}
                                                    className={`p-2.5 rounded-xl transition-all hover:scale-110 active:scale-90 disabled:opacity-50 ${member.is_group_admin ? 'text-[#C9A24A] bg-[#1E4D2B] hover:bg-[#173d22]' : 'text-slate-400 hover:text-[#1E4D2B] hover:bg-emerald-50'}`}
                                                    title={member.is_group_admin ? 'Administra este grupo · clic para quitarle el acceso' : 'Hacer administrador del grupo (verá el panel de este grupo)'}
                                                    aria-label={member.is_group_admin ? `Quitar a ${formatMemberName(member)} de administrador del grupo` : `Hacer a ${formatMemberName(member)} administrador del grupo`}
                                                    aria-pressed={!!member.is_group_admin}
                                                >
                                                    {savingAdminId === (member.user_id || member.id) ? <Loader2 className="w-4.5 h-4.5 animate-spin" /> : <Shield className="w-4.5 h-4.5" />}
                                                </button>}
                                                <button
                                                    onClick={() => onManageMemberStatus(member.id)}
                                                    className="p-2.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition-all hover:scale-110 active:scale-90"
                                                    title="Estado y suspensión"
                                                    aria-label={`Estado y suspensión de ${formatMemberName(member)}`}
                                                >
                                                    <UserMinus className="w-4.5 h-4.5" />
                                                </button>
                                                {notificationsEnabled && canManage && regular(member) && <button
                                                    onClick={() => setNotificationMember(member)}
                                                    className="p-2.5 text-slate-400 hover:text-violet-700 hover:bg-violet-50 rounded-xl transition-all hover:scale-110 active:scale-90"
                                                    title="Preferencias de avisos"
                                                    aria-label={`Avisos de ${formatMemberName(member)}`}
                                                >
                                                    <Bell className="w-4.5 h-4.5" />
                                                </button>}
                                                {canManage && <button
                                                    onClick={() => setMemberToRemove(member)}
                                                    className="p-2.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-all hover:scale-110 active:scale-90"
                                                    title="Eliminar del Grupo"
                                                >
                                                    <Trash2 className="w-4.5 h-4.5" />
                                                </button>}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {nameDialog && <ExtraAccountNameDialog
                ownerName={nameDialog.rename ? (nameDialog.member.family_head_name || '') : formatMemberName(nameDialog.member)}
                currentLabel={nameDialog.rename ? nameDialog.member.first_name : undefined}
                busy={creatingExtra !== null}
                onSubmit={(name) => void saveExtraAccountName(name)}
                onClose={() => setNameDialog(null)}
            />}

            <AssignFamilyHeadModal
                isOpen={!!assigningMember}
                onClose={() => setAssigningMember(null)}
                currentMember={assigningMember}
                allMembers={group.members}
                onUpdateRelationship={onAssignFamilyHead}
            />

            <MemberEditModal
                isOpen={!!editingMember}
                onClose={() => setEditingMember(null)}
                member={editingMember}
                onSave={onUpdateMember}
            />
            {notificationMember && <RecipientsModal
                allMembers={group.members}
                initialMember={notificationMember}
                onSetNotificationMode={onSetNotificationMode}
                onSetGroupAdmin={onSetGroupAdmin}
                onClose={() => setNotificationMember(null)}
                getAvatarColor={getAvatarColor}
                onOpenSuspensionDetails={onManageMemberStatus}
            />}
        </>
    );
}
