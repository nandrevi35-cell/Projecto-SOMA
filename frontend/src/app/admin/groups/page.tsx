"use client";

import React, { useState, useEffect } from 'react';
import { PiggyBank, Plus, Users as UsersIcon, Search, Calendar, ChevronRight, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import CreateGroupModal from '@/components/admin/CreateGroupModal';
import GroupCodeChip from '@/components/admin/GroupCodeChip';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import AdminSidebar from '@/components/admin/Sidebar';
import { useTime } from '@/context/TimeContext';
import { formatMemberName } from '@/lib/memberName';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { toast } from 'sonner';

const ICON_MAP: any = {
    PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck
};

interface GroupData {
    id: string;
    name: string;
    slug?: string;
    icon?: string;
    description?: string;
    created_at: string;
    member_count: number;
    members: any[];
    link_code?: string | null;
}

export default function GroupsPage() {
    const [groups, setGroups] = useState<GroupData[]>([]);
    const [loading, setLoading] = useState(true);
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [groupToDelete, setGroupToDelete] = useState<GroupData | null>(null);
    const [collapsed, setCollapsed] = useState(false);
    const { currentTime } = useTime();

    const handleDeleteGroup = async () => {
        if (!groupToDelete) return;

        try {
            const res = await fetch(`/api/admin/groups?id=${groupToDelete.id}`, { method: 'DELETE' });
            if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), 'No se pudo eliminar el grupo'));
            toast.success('Grupo eliminado');
            fetchGroups();
            setGroupToDelete(null);
        } catch (error) {
            console.error('Error deleting group', error);
            toast.error(error instanceof Error ? error.message : 'No se pudo eliminar el grupo');
            setGroupToDelete(null);
        }
    };

    useEffect(() => {
        fetchGroups();
    }, []);

    const fetchGroups = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/admin/groups');
            if (res.ok) {
                const data = await res.json();
                setGroups(data);
            }
        } catch (error) {
            console.error('Failed to fetch groups', error);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#f8fafc] flex font-sans">
            <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} />

            <div data-management-content className={`min-w-0 flex-1 pt-14 pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-all duration-300 lg:pt-0 lg:pb-0 ${collapsed ? 'lg:ml-[80px]' : 'lg:ml-[280px]'}`}>
                <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 2xl:px-12">
                    {/* Header */}
                    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            <h2 className="text-3xl font-bold text-slate-800 tracking-tight">Grupos de Ahorro</h2>
                            <p className="text-slate-500 mt-1">Gestiona los grupos y sus participantes.</p>
                        </div>
                        <button
                            onClick={() => setIsCreateModalOpen(true)}
                            className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-5 py-2.5 rounded-xl font-bold shadow-lg shadow-slate-900/20 transition-all hover:scale-105 active:scale-95"
                        >
                            <Plus className="w-5 h-5" />
                            <span>Crear Grupo</span>
                        </button>
                    </div>

                    {/* Content */}
                    {loading ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {[1, 2, 3].map(i => (
                                <div key={i} className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm h-48 animate-pulse/50">
                                    <div className="h-6 w-1/3 bg-slate-100 rounded mb-4" />
                                    <div className="h-4 w-full bg-slate-50 rounded mb-2" />
                                    <div className="h-4 w-2/3 bg-slate-50 rounded" />
                                </div>
                            ))}
                        </div>
                    ) : groups.length === 0 ? (
                        <div className="text-center py-20 bg-white rounded-2xl border border-slate-100 shadow-sm">
                            <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300">
                                <PiggyBank className="w-8 h-8" />
                            </div>
                            <h3 className="text-lg font-bold text-slate-900 mb-1">No hay grupos creados</h3>
                            <p className="text-slate-500 text-sm mb-6">Crea el primer grupo de ahorro para comenzar.</p>
                            <button
                                onClick={() => setIsCreateModalOpen(true)}
                                className="text-emerald-600 font-bold hover:underline"
                            >
                                Crear un grupo ahora &rarr;
                            </button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {groups.map(group => {
                                const IconComponent = ICON_MAP[group.icon || 'PiggyBank'] || PiggyBank;
                                return (
                                    <motion.div
                                        key={group.id}
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all group overflow-hidden"
                                    >
                                        <div className="p-6">
                                            <div className="flex justify-between items-start mb-4">
                                                <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                                                    <IconComponent className="w-5 h-5" />
                                                </div>
                                                <div className="flex -space-x-2">
                                                    {group.members.slice(0, 3).map((m, i) => (
                                                        <div key={i} className="w-8 h-8 rounded-full border-2 border-white bg-slate-100 flex items-center justify-center text-[10px] font-bold text-slate-500" title={formatMemberName(m)}>
                                                            {m.first_name[0]}{m.last_name[0]}
                                                        </div>
                                                    ))}
                                                    {group.member_count > 3 && (
                                                        <div className="w-8 h-8 rounded-full border-2 border-white bg-slate-50 flex items-center justify-center text-[10px] font-bold text-slate-400">
                                                            +{group.member_count - 3}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <h3 className="text-lg font-bold text-slate-900 mb-1 line-clamp-1">{group.name}</h3>
                                            <div className="text-xs text-slate-500 flex items-center gap-1 mb-6">
                                                <Calendar className="w-3 h-3" />
                                                Creado: {new Date(group.created_at).toLocaleDateString()}
                                            </div>
                                            <div className="-mt-3 mb-5 flex items-center gap-2 text-xs text-slate-500">
                                                <span>Código</span>
                                                <GroupCodeChip code={group.link_code} />
                                            </div>


                                            <div className="flex items-center justify-between pt-4 border-t border-slate-50">
                                                <div className="text-sm font-medium text-slate-600 flex items-center gap-1.5">
                                                    <UsersIcon className="w-4 h-4 text-slate-400" />
                                                    {group.member_count} Miembros
                                                </div>
                                                <div className="flex items-center gap-6 sm:gap-3">
                                                    {/* Separada de "Ver detalles" para no borrar un grupo con el pulgar por error. */}
                                                    <button
                                                        onClick={() => setGroupToDelete(group)}
                                                        className="flex h-11 w-11 items-center justify-center text-slate-400 hover:text-red-500 transition-colors hover:bg-red-50 rounded-lg sm:h-auto sm:w-auto sm:p-1"
                                                        title="Eliminar Grupo"
                                                        aria-label={`Eliminar grupo ${group.name}`}
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                    <a href={`/admin/groups/${group.slug || group.id}`} className="flex min-h-11 items-center gap-1 rounded-xl bg-emerald-50 px-4 text-sm font-bold text-emerald-700 hover:text-emerald-800 sm:min-h-0 sm:bg-transparent sm:px-0 sm:text-emerald-600">
                                                        Ver Detalles <ChevronRight className="w-4 h-4" />
                                                    </a>
                                                </div>
                                            </div>
                                        </div>
                                    </motion.div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            <CreateGroupModal
                isOpen={isCreateModalOpen}
                onClose={() => setIsCreateModalOpen(false)}
                onSuccess={fetchGroups}
            />

            <ConfirmationModal
                isOpen={!!groupToDelete}
                title="¿Eliminar Grupo?"
                message={`Estás a punto de eliminar el grupo "${groupToDelete?.name}". Esta acción no se puede deshacer y desvinculará a los miembros.`}
                confirmText="Eliminar Grupo"
                onConfirm={handleDeleteGroup}
                onClose={() => setGroupToDelete(null)}
                type="danger"
            />
        </div>
    );
}
