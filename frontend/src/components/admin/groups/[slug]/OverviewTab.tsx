import React, { useState } from 'react';
import { PiggyBank, Calendar, Users, UserPlus, Trash2, Check, ShieldCheck, UserCog, CreditCard, Edit2, Phone, Activity, Settings } from 'lucide-react';
import { GroupDetails, Member } from '@/app/admin/groups/[slug]/types';
import { ICON_MAP } from '@/app/admin/groups/[slug]/constants';
import AssignFamilyHeadModal from './AssignFamilyHeadModal';
import MemberEditModal from './MemberEditModal';

interface OverviewTabProps {
    group: GroupDetails;
    setShowAddModal: (show: boolean) => void;
    setMemberToRemove: (member: Member | null) => void;
    getAvatarColor: (firstName: string, lastName: string) => string;
    calculateAge: (dateString?: string) => number | null;
    onAssignFamilyHead: (memberId: string, headId: string | null) => Promise<any>;
    onUpdateMember: (userId: string, memberData: any) => Promise<void>;
}

export default function OverviewTab({
    group,
    setShowAddModal,
    setMemberToRemove,
    getAvatarColor,
    calculateAge,
    onAssignFamilyHead,
    onUpdateMember
}: OverviewTabProps) {
    const IconComponent = ICON_MAP[group.icon || 'PiggyBank'] || PiggyBank;
    const [assigningMember, setAssigningMember] = useState<Member | null>(null);
    const [editingMember, setEditingMember] = useState<Member | null>(null);

    return (
        <>
            {/* Banner Card */}
            <div className="bg-white rounded-3xl p-8 border border-slate-200 shadow-sm mb-8 flex items-center justify-between relative overflow-hidden">
                {/* Decoration Bg */}
                <div className="absolute -right-10 -top-10 w-64 h-64 bg-emerald-50 rounded-full blur-3xl opacity-50 pointer-events-none" />

                <div className="flex items-center gap-6 relative z-10">
                    <div className="w-20 h-20 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shadow-inner">
                        <IconComponent className="w-10 h-10" />
                    </div>
                    <div>
                        <h1 className="text-3xl font-black text-slate-900 mb-2 tracking-tighter">{group.name}</h1>
                        <div className="flex items-center gap-4 text-slate-500 text-sm">
                            <div className="flex items-center gap-1.5 px-3 py-1 bg-slate-50 rounded-full border border-slate-100">
                                <Calendar className="w-4 h-4" />
                                Createdo: {new Date(group.created_at).toLocaleDateString()}
                            </div>
                            <div className="flex items-center gap-1.5 px-3 py-1 bg-slate-50 rounded-full border border-slate-100">
                                <Users className="w-4 h-4" />
                                {group.member_count} Miembros
                            </div>
                        </div>
                    </div>
                </div>

                {/* Actions */}
                <div className="relative z-10">
                    <button
                        onClick={() => setShowAddModal(true)}
                        className="flex items-center gap-2 bg-slate-900 hover:bg-black text-white px-6 py-3 rounded-2xl font-black shadow-xl shadow-slate-900/20 transition-all hover:scale-[1.02] active:scale-95"
                    >
                        <UserPlus className="w-5 h-5" />
                        <span>Agregar Miembros</span>
                    </button>
                </div>
            </div>

            <h2 className="text-2xl font-black text-slate-800 mb-6 px-1 tracking-tighter">Participantes</h2>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left border-collapse">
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
                                    Estado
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
                        {group.members.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="p-8 text-center text-slate-400">
                                    No hay miembros en este grupo aún.
                                </td>
                            </tr>
                        ) : (
                            group.members.map((member) => {
                                const age = calculateAge(member.fecha_nacimiento);
                                const dob = member.fecha_nacimiento
                                    ? new Date(member.fecha_nacimiento).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
                                    : 'N/A';

                                return (
                                    <tr key={member.id} className="hover:bg-slate-50 transition-colors group">
                                        <td className="py-6 px-6">
                                            <div className="flex items-center gap-4">
                                                <div className={`w-12 h-12 rounded-2xl border-2 border-white flex items-center justify-center font-black text-sm shrink-0 shadow-sm ${getAvatarColor(member.first_name, member.last_name)} text-white`}>
                                                    {member.first_name[0]}{member.last_name[0]}
                                                </div>
                                                <div>
                                                    <span className="font-bold text-slate-900 group-hover:text-emerald-600 transition-colors whitespace-nowrap block">
                                                        {(`${member.last_name || ''} ${member.second_last_name || ''} ${member.first_name || ''} ${member.middle_name || ''}`).trim().toLowerCase().replace(/\b\w/g, s => s.toUpperCase())}
                                                    </span>
                                                    <div className="flex flex-col gap-0.5">
                                                        <div className="text-xs font-medium text-slate-500 mt-0.5">
                                                            Unido: {new Date(member.created_at).toLocaleDateString()}
                                                        </div>
                                                        {member.family_head_id && (
                                                            <div className="text-[10px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded w-fit flex items-center gap-1 border border-slate-200 mt-0.5">
                                                                <Users className="w-2.5 h-2.5" />
                                                                Fam: {member.family_head_name}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="py-6 px-6 text-slate-400 font-mono text-sm font-bold">{member.cedula}</td>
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
                                            <div className="text-sm font-bold text-slate-900">{member.email}</div>
                                            <div className="text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-tighter">{member.telefono || 'Sin teléfono'}</div>
                                        </td>
                                        <td className="py-6 px-6">
                                            <div className="flex flex-wrap gap-2 justify-center">
                                                {member.is_active ?
                                                    <div className="bg-emerald-50 text-emerald-700 border border-emerald-100 px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                                                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                                        Activo
                                                    </div> :
                                                    <div className="bg-amber-50 text-amber-700 border border-amber-100 px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                                                        <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                                        Espera
                                                    </div>
                                                }
                                            </div>
                                        </td>
                                        <td className="py-6 px-8 text-right">
                                            <div className="flex items-center justify-end gap-3">
                                                <button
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
                                                </button>
                                                <button
                                                    onClick={() => setMemberToRemove(member)}
                                                    className="p-2.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-all hover:scale-110 active:scale-90"
                                                    title="Eliminar del Grupo"
                                                >
                                                    <Trash2 className="w-4.5 h-4.5" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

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
        </>
    );
}

