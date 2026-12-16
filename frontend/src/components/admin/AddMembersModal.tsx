import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { X, Users, Check, Search, Loader2 } from 'lucide-react';
import { formatMemberName } from '@/lib/memberName';
import type { ResponsibilitiesResponse } from '@/lib/families';
import { formatPersonName } from '@/lib/memberName';
import { somaAlert } from '@/components/ui/SomaDialog';

interface User {
    id: string;
    first_name: string;
    last_name: string;
    cedula: string;
}

interface AddMembersModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** Recibe a quiénes se agregó, para asignarles cuotas. */
    onSuccess: (addedIds: string[]) => void;
    groupSlug: string;
    existingMemberIds: Set<string>;
}

export default function AddMembersModal({ isOpen, onClose, onSuccess, groupSlug, existingMemberIds }: AddMembersModalProps) {
    const [availableUsers, setAvailableUsers] = useState<User[]>([]);
    const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());
    const [loading, setLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [submitting, setSubmitting] = useState(false);
    // Aval de quienes entran (docs/familias-y-avales.md): solo socios que pueden avalar.
    const [guarantors, setGuarantors] = useState<Array<{ id: string; name: string }>>([]);
    const [guarantorId, setGuarantorId] = useState('');

    useEffect(() => {
        if (isOpen) {
            setSelectedUsers(new Set());
            setGuarantorId('');
            fetchUsers();
            fetch(`/api/admin/groups/${groupSlug}/responsibilities`)
                .then(res => res.ok ? res.json() as Promise<ResponsibilitiesResponse> : null)
                .then(data => setGuarantors((data?.members ?? []).filter(m => m.canGuarantee.eligible)
                    .map(m => ({ id: m.id, name: formatPersonName(m).toLowerCase().replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()) }))
                    .sort((a, b) => a.name.localeCompare(b.name))))
                .catch(() => setGuarantors([]));
        }
    }, [isOpen]);

    const fetchUsers = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/admin/users?active=true');
            if (res.ok) {
                const data = await res.json();
                // Filter out users already in the group
                const filtered = data.filter((u: any) => u.is_active && !existingMemberIds.has(u.id));
                setAvailableUsers(filtered);
            }
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    const handleSubmit = async () => {
        if (selectedUsers.size === 0) return;
        setSubmitting(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupSlug}/members`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    members: Array.from(selectedUsers)
                })
            });

            if (res.ok) {
                if (guarantorId) {
                    const results = await Promise.all(Array.from(selectedUsers).map(id => fetch(`/api/admin/groups/${groupSlug}/members/${id}/guarantor`, {
                        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guarantorId }),
                    }).then(r => r.ok).catch(() => false)));
                    if (results.some(ok => !ok)) await somaAlert({ title: 'Faltó registrar algunos avales', message: 'Se agregaron, pero no se pudo registrar el aval de todos. Revísalo en la pestaña Responsables.' });
                }
                onSuccess(Array.from(selectedUsers));
                onClose();
            }
        } catch (error) {
            console.error(error);
        } finally {
            setSubmitting(false);
        }
    };

    const toggleUser = (id: string) => {
        const newSet = new Set(selectedUsers);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedUsers(newSet);
    };

    const toggleSelectAll = () => {
        if (selectedUsers.size === availableUsers.length) {
            setSelectedUsers(new Set());
        } else {
            setSelectedUsers(new Set(availableUsers.map(u => u.id)));
        }
    };

    const filteredUsers = availableUsers.filter(u =>
        (u.first_name + ' ' + u.last_name + ' ' + u.cedula).toLowerCase().includes(search.toLowerCase())
    );

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center sm:p-4">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
                    />
                    <motion.div
                        initial={{ scale: 0.95, opacity: 0, y: 20 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.95, opacity: 0, y: 20 }}
                        className="relative z-10 flex h-[100dvh] w-full flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[85vh] sm:max-w-lg sm:rounded-2xl"
                    >
                        {/* Header */}
                        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-white px-4 py-4 sm:px-6">
                            <h3 className="font-bold text-lg text-slate-900">Agregar Miembros</h3>
                            <button onClick={onClose} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-slate-100">
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>

                        {/* Body */}
                        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                            <div className="mb-3 flex flex-wrap items-center gap-2">
                                <label className="block text-sm font-bold text-slate-700">Participantes Disponibles</label>
                                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                                    {selectedUsers.size} seleccionados
                                </span>
                                <button
                                    onClick={toggleSelectAll}
                                    className="ml-auto min-h-10 text-xs font-bold text-emerald-600 hover:text-emerald-700 hover:underline"
                                >
                                    {selectedUsers.size === availableUsers.length ? 'Deseleccionar Todos' : 'Seleccionar Todos'}
                                </button>
                            </div>

                            <div className="relative mb-3">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <input
                                    type="text"
                                    placeholder="Buscar usuario..."
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2 text-sm focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                />
                            </div>

                            <div className="h-[min(48dvh,24rem)] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 sm:h-96">
                                {loading ? (
                                    <div className="flex items-center justify-center h-full text-slate-400 gap-2">
                                        <Loader2 className="w-5 h-5 animate-spin" /> Cargando usuarios...
                                    </div>
                                ) : filteredUsers.length === 0 ? (
                                    <div className="flex items-center justify-center h-full text-slate-400 text-sm p-4 text-center">
                                        No se encontraron usuarios disponibles. <br /> (Todos los usuarios activos ya están en el grupo)
                                    </div>
                                ) : (
                                    <div className="divide-y divide-slate-100">
                                        {filteredUsers.map(user => (
                                            <button
                                                key={user.id}
                                                type="button"
                                                onClick={() => toggleUser(user.id)}
                                                aria-pressed={selectedUsers.has(user.id)}
                                                className={`flex min-h-14 w-full items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-white ${selectedUsers.has(user.id) ? 'bg-white' : ''}`}
                                            >
                                                <div className="flex min-w-0 items-center gap-3">
                                                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${selectedUsers.has(user.id) ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                                                        {user.first_name[0]}{user.last_name[0]}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p className={`break-words text-sm font-medium ${selectedUsers.has(user.id) ? 'text-emerald-900' : 'text-slate-700'}`}>
                                                            {formatMemberName(user)}
                                                        </p>
                                                        <p className="text-[10px] text-slate-400">{user.cedula}</p>
                                                    </div>
                                                </div>
                                                {selectedUsers.has(user.id) && <Check className="h-4 w-4 shrink-0 text-emerald-600" />}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>

                        {selectedUsers.size > 0 && guarantors.length > 0 && (
                            <div className="shrink-0 border-t border-slate-100 bg-white px-4 py-3 sm:px-6">
                                <label className="block text-sm font-bold text-slate-700">
                                    ¿Quién {selectedUsers.size === 1 ? 'la' : 'los'} avala? <span className="font-normal text-slate-500">(opcional)</span>
                                    <select value={guarantorId} onChange={(e) => setGuarantorId(e.target.value)}
                                        className="mt-1 block min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm">
                                        <option value="">Sin aval por ahora</option>
                                        {guarantors.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                                    </select>
                                </label>
                                <p className="mt-1 text-xs text-slate-500">Responde con su ahorro si quien entra deja deudas. Recibe un WhatsApp.</p>
                            </div>
                        )}

                        {/* Footer */}
                        <div className="flex shrink-0 gap-3 border-t border-slate-100 bg-slate-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                            <button onClick={onClose} className="min-h-11 flex-1 rounded-xl px-3 font-bold text-slate-600 transition-colors hover:bg-slate-200/50 sm:flex-none sm:px-5">
                                Cancelar
                            </button>
                            <button
                                onClick={handleSubmit}
                                disabled={selectedUsers.size === 0 || submitting}
                                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 font-bold text-white shadow-lg shadow-emerald-900/20 hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-6"
                            >
                                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                                Agregar ({selectedUsers.size})
                            </button>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
}
