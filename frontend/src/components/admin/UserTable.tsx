"use client";

import MobileDisclosure from '@/components/ui/MobileDisclosure';
import React, { useState } from 'react';
import {
    MoreVertical, CheckSquare, Square, ChevronDown, ChevronUp,
    Search, Filter, Download, Trash2, Edit2, ShieldCheck, Ban, Check, KeyRound
} from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { useTime } from '@/context/TimeContext';
import { formatMemberName } from '@/lib/memberName';

interface UserData {
    id: string;
    first_name: string;
    middle_name?: string;
    last_name: string;
    second_last_name?: string;
    cedula: string;
    email: string;
    telefono: string;
    whatsapp_verified: boolean;
    is_active: boolean;
    created_at: string;
    group_names?: string[];
    [key: string]: any;
}

interface UserTableProps {
    users: UserData[];
    onEdit: (user: UserData) => void;
    onDelete: (user: UserData) => void;
    onBulkDelete: (ids: string[]) => void;
    onApprove: (ids: string[]) => void;
    onSuspend: (ids: string[]) => void;
    /** Respaldo cuando el mensaje «Mi cédula es…» llegó al celular de SOMA pero no al servidor. */
    onVerifyWhatsapp?: (user: UserData) => void;
    /** «Restablecer contraseña»: vuelve a ser la cédula (docs/activacion-de-cuentas.md). */
    onResetPassword?: (user: UserData) => void;
    loading: boolean;
    mode: 'pending' | 'active'; // New prop
}

export default function UserTable({ users, onApprove, onSuspend, onVerifyWhatsapp, onResetPassword, onEdit, onDelete, onBulkDelete, mode }: UserTableProps) {
    const { currentTime } = useTime(); // Hook into simulated time
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [filter, setFilter] = useState('');
    const [sortField, setSortField] = useState<keyof UserData>('last_name');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

    // Sort & Filter
    const filteredAndSorted = users
        .filter(u =>
            `${u.first_name} ${u.middle_name || ''} ${u.last_name} ${u.second_last_name || ''}`.toLowerCase().includes(filter.toLowerCase()) ||
            u.cedula?.includes(filter) ||
            u.email?.toLowerCase().includes(filter.toLowerCase())
        )
        .sort((a, b) => {
            const valA = a[sortField];
            const valB = b[sortField];

            // Custom sort for names to include second names/last names
            if (sortField === 'last_name') {
                const nameA = `${a.last_name} ${a.second_last_name || ''} ${a.first_name} ${a.middle_name || ''}`.toLowerCase();
                const nameB = `${b.last_name} ${b.second_last_name || ''} ${b.first_name} ${b.middle_name || ''}`.toLowerCase();
                return sortDir === 'asc' ? nameA.localeCompare(nameB) : nameB.localeCompare(nameA);
            }

            if (valA < valB) return sortDir === 'asc' ? -1 : 1;
            if (valA > valB) return sortDir === 'asc' ? 1 : -1;
            return 0;
        });

    const toggleSelect = (id: string) => {
        const newSelected = new Set(selected);
        if (newSelected.has(id)) newSelected.delete(id);
        else newSelected.add(id);
        setSelected(newSelected);
    };

    const toggleSelectAll = () => {
        if (selected.size === users.length) setSelected(new Set());
        else setSelected(new Set(users.map(u => u.id)));
    };

    const handleSort = (field: keyof UserData) => {
        if (sortField === field) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
        else {
            setSortField(field);
            setSortDir('asc');
        }
    };
    const calculateAge = (dateString?: string) => {
        if (!dateString) return null;
        const today = currentTime; // Use Simulated Time
        const birthDate = new Date(dateString);
        let age = today.getFullYear() - birthDate.getFullYear();
        const m = today.getMonth() - birthDate.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
            age--;
        }
        return age;
    };

    return (
        <div className="space-y-4">
            {/* Toolbar */}
            <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <div className="relative w-full md:w-96">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
                    <input
                        type="text"
                        placeholder="Buscar por nombre, cédula o email..."
                        className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all outline-none"
                        value={filter}
                        onChange={e => setFilter(e.target.value)}
                    />
                </div>

                <div className="flex items-center gap-2 text-sm text-slate-500">
                    <span className="bg-slate-100 px-3 py-1 rounded-md font-medium">{filteredAndSorted.length} Usuarios</span>
                </div>
            </div>

            {/* Bulk Action Bar */}
            <AnimatePresence>
                {selected.size > 0 && (
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 20 }}
                        className="fixed inset-x-3 bottom-3 z-50 flex max-h-[40vh] flex-wrap items-center justify-center gap-3 overflow-y-auto rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-2xl sm:inset-x-auto sm:bottom-8 sm:left-1/2 sm:-translate-x-1/2 sm:flex-nowrap sm:gap-6 sm:rounded-full sm:px-6"
                    >
                        <span className="font-bold text-slate-200">{selected.size} seleccionados</span>
                        <div className="h-6 w-px bg-slate-700" />

                        {/* Calculate counts dynamically */}
                        {(() => {
                            const selectedUsersList = users.filter(u => selected.has(u.id));
                            const pendingCount = selectedUsersList.filter(u => !u.is_active).length;
                            const activeCount = selectedUsersList.filter(u => u.is_active).length;

                            return (
                                <>
                                    {pendingCount > 0 && (
                                        <button
                                            onClick={() => {
                                                const ids = selectedUsersList.filter(u => !u.is_active).map(u => u.id);
                                                onApprove(ids);
                                                setSelected(new Set());
                                            }}
                                            className="hover:text-emerald-400 flex items-center gap-2 font-medium transition-colors"
                                        >
                                            <ShieldCheck className="w-5 h-5" />
                                            Aprobar {pendingCount > 1 ? `(${pendingCount})` : ''}
                                        </button>
                                    )}

                                    {pendingCount > 0 && activeCount > 0 && (
                                        <div className="h-6 w-px bg-slate-700" />
                                    )}

                                    {activeCount > 0 && (
                                        <button
                                            onClick={() => {
                                                const ids = selectedUsersList.filter(u => u.is_active).map(u => u.id);
                                                onSuspend(ids);
                                                setSelected(new Set());
                                            }}
                                            className="hover:text-red-400 flex items-center gap-2 font-medium transition-colors"
                                        >
                                            <Ban className="w-5 h-5" />
                                            Suspender {activeCount > 1 ? `(${activeCount})` : ''}
                                        </button>
                                    )}

                                    <div className="h-6 w-px bg-slate-700" />

                                    <button
                                        onClick={() => {
                                            const ids = Array.from(selected);
                                            onBulkDelete(ids);
                                            setSelected(new Set());
                                        }}
                                        className="hover:text-rose-400 flex items-center gap-2 font-medium transition-colors"
                                    >
                                        <Trash2 className="w-5 h-5" />
                                        Eliminar {selected.size > 1 ? `(${selected.size})` : ''}
                                    </button>
                                </>
                            );
                        })()}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Table */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="divide-y divide-slate-100 xl:hidden">
                    {filteredAndSorted.length > 0 && <div className="flex items-center justify-between p-4"><span className="text-xs font-bold uppercase tracking-wide text-slate-500">{filteredAndSorted.length} usuarios</span><button onClick={toggleSelectAll} className="min-h-11 px-2 text-sm font-bold text-emerald-700">{selected.size === filteredAndSorted.length ? 'Deseleccionar' : 'Seleccionar todos'}</button></div>}
                    {filteredAndSorted.map(user => (
                        <article key={user.id} className="px-4 py-3 sm:p-5">
                            <div className="flex items-start gap-3">
                                <button aria-label={`Seleccionar a ${formatMemberName(user)}`} onClick={() => toggleSelect(user.id)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-emerald-700">{selected.has(user.id) ? <CheckSquare className="h-5 w-5" /> : <Square className="h-5 w-5" />}</button>
                                <div className="min-w-0 flex-1"><h3 className="break-words font-bold text-slate-900">{formatMemberName(user)}</h3><p className="mt-1 text-xs text-slate-500">Cédula {user.cedula} · {user.is_active ? 'Activo' : 'Pendiente'}</p></div>
                            </div>
                            <div className="mt-3"><MobileDisclosure title="Contacto y acciones"><div className="space-y-1 text-sm text-slate-600 sm:mt-3 sm:pl-14"><p className="break-all">{user.email}</p><p>{user.telefono || 'Sin teléfono'}</p>{user.group_names?.length ? <p className="break-words text-xs text-slate-500">Grupos: {user.group_names.join(', ')}</p> : null}</div><div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 sm:mt-4 sm:border-0 sm:pt-0">
                                <button onClick={() => onEdit(user)} className="min-h-11 rounded-xl bg-emerald-50 px-4 text-sm font-bold text-emerald-800">Editar</button>
                                <button onClick={() => user.is_active ? onSuspend([user.id]) : onApprove([user.id])} className="min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700">{user.is_active ? 'Suspender' : 'Aprobar'}</button>
                                {!user.whatsapp_verified && onVerifyWhatsapp && <button onClick={() => onVerifyWhatsapp(user)} className="min-h-11 rounded-xl bg-amber-50 px-4 text-sm font-bold text-amber-800">Verificar WhatsApp</button>}
                                {onResetPassword && <button onClick={() => onResetPassword(user)} className="min-h-11 rounded-xl bg-sky-50 px-4 text-sm font-bold text-sky-800">Restablecer contraseña</button>}
                                <button onClick={() => onDelete(user)} className="min-h-11 rounded-xl bg-rose-50 px-4 text-sm font-bold text-rose-700">Eliminar</button>
                            </div></MobileDisclosure></div>
                        </article>
                    ))}
                    {filteredAndSorted.length === 0 && <p className="p-8 text-center text-sm text-slate-500">No se encontraron usuarios.</p>}
                </div>
                <div className="hidden overflow-x-auto xl:block">
                    <table className="w-full text-left">
                        <thead className="bg-[#f8fafc] border-b border-slate-200">
                            <tr>
                                <th className="p-4 w-12">
                                    <button onClick={toggleSelectAll} className="text-slate-400 hover:text-slate-600 transition-colors">
                                        {selected.size === filteredAndSorted.length && filteredAndSorted.length > 0 ? <CheckSquare className="w-5 h-5 text-emerald-600" /> : <Square className="w-5 h-5" />}
                                    </button>
                                </th>
                                <th onClick={() => handleSort('last_name')} className="p-4 text-sm font-semibold text-slate-600 cursor-pointer hover:bg-slate-50 transition-colors select-none">Usuario (Alfabético)</th>
                                <th onClick={() => handleSort('cedula')} className="p-4 text-sm font-semibold text-slate-600 cursor-pointer hover:bg-slate-50 transition-colors select-none">Identificación</th>
                                <th onClick={() => handleSort('fecha_nacimiento')} className="p-4 text-sm font-semibold text-slate-600 cursor-pointer hover:bg-slate-50 transition-colors select-none">Edad</th>
                                <th onClick={() => handleSort('email')} className="p-4 text-sm font-semibold text-slate-600 cursor-pointer hover:bg-slate-50 transition-colors select-none">Contacto</th>
                                <th className="p-4 text-sm font-semibold text-slate-600">Estado</th>
                                <th className="p-4 text-right text-sm font-semibold text-slate-600">Acciones</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {filteredAndSorted.map(user => {
                                const age = calculateAge(user.fecha_nacimiento);
                                const dob = user.fecha_nacimiento
                                    ? new Date(user.fecha_nacimiento).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
                                    : 'N/A';

                                return (
                                    <tr key={user.id} className={`group hover:bg-slate-50 transition-colors ${selected.has(user.id) ? 'bg-emerald-50/60' : ''}`}>
                                        <td className="p-4">
                                            <button onClick={() => toggleSelect(user.id)} className="text-slate-400 hover:text-emerald-600 transition-colors">
                                                {selected.has(user.id) ? <CheckSquare className="w-5 h-5 text-emerald-600" /> : <Square className="w-5 h-5" />}
                                            </button>
                                        </td>
                                        <td className="p-4">
                                            <div className="flex items-center gap-3">
                                                {/* Colorful Avatar */}
                                                {(() => {
                                                    const name = `${user.first_name || ''}${user.last_name || ''}`;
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
                                                    const colorClass = colors[Math.abs(hash) % colors.length];

                                                    return (
                                                        <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm shrink-0 shadow-sm ${colorClass}`}>
                                                            {user.first_name?.[0]}{user.last_name?.[0]}
                                                        </div>
                                                    );
                                                })()}

                                                <div>
                                                    <div className="font-semibold text-slate-900">
                                                        {filteredAndSorted.length > 0 && (
                                                            <>
                                                                {formatMemberName(user)}
                                                            </>
                                                        )}
                                                    </div>
                                                    <div className="text-xs font-medium text-slate-500 mt-0.5">Registrado: {new Date(user.created_at).toLocaleDateString()}</div>

                                                    {/* Group Participation Badge */}
                                                    <div className="mt-1 flex flex-wrap gap-1">
                                                        {user.group_names && user.group_names.length > 0 ? (
                                                            user.group_names.map((groupName: string, idx: number) => (
                                                                <span key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100 max-w-[200px] truncate" title={groupName}>
                                                                    💰 {groupName}
                                                                </span>
                                                            ))
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
                                                                🌱 Nuevo
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="p-4 font-mono text-sm font-medium text-slate-600">{user.cedula}</td>
                                        <td className="p-4">
                                            {age !== null ? (
                                                <div>
                                                    <div className="font-bold text-slate-800">{age} años</div>
                                                    <div className="text-xs text-slate-500 capitalize mt-0.5">{dob}</div>
                                                </div>
                                            ) : (
                                                <span className="text-slate-400 text-sm">-</span>
                                            )}
                                        </td>
                                        <td className="p-4">
                                            <div className="text-sm font-medium text-slate-900">{user.email}</div>
                                            <div className="text-xs text-slate-500 mt-0.5">{user.telefono || 'Sin teléfono'}</div>
                                        </td>
                                        <td className="p-4">
                                            <div className="flex flex-wrap gap-2">
                                                {user.whatsapp_verified ?
                                                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 w-fit"><Check className="w-3 h-3" /> WA</span> :
                                                    (onVerifyWhatsapp
                                                        ? <button onClick={() => onVerifyWhatsapp(user)} className="bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 px-2.5 py-0.5 rounded-full text-[11px] font-bold w-fit transition-colors" title="Marcar el WhatsApp como verificado después de revisar el chat en el celular de SOMA">No WA · Verificar</button>
                                                        : <span className="bg-slate-50 text-slate-500 border border-slate-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold w-fit">No WA</span>)
                                                }
                                                {user.is_active ?
                                                    <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold w-fit">Activo</span> :
                                                    <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 w-fit"><ShieldCheck className="w-3 h-3" /> Pendiente</span>
                                                }
                                            </div>
                                        </td>
                                        <td className="p-4 text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                <button onClick={() => onEdit(user)} className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors" title="Editar">
                                                    <Edit2 className="w-4 h-4" />
                                                </button>
                                                {!user.is_active && (
                                                    <button onClick={() => onApprove([user.id])} className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors" title="Aprobar">
                                                        <ShieldCheck className="w-4 h-4" />
                                                    </button>
                                                )}
                                                {user.is_active && (
                                                    <button onClick={() => onSuspend([user.id])} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="Suspender">
                                                        <Ban className="w-4 h-4" />
                                                    </button>
                                                )}
                                                {onResetPassword && (
                                                    <button onClick={() => onResetPassword(user)} className="p-2 text-slate-400 hover:text-sky-700 hover:bg-sky-50 rounded-lg transition-colors" title="Restablecer contraseña (vuelve a ser su cédula)" aria-label="Restablecer contraseña">
                                                        <KeyRound className="w-4 h-4" />
                                                    </button>
                                                )}
                                                <button onClick={() => onDelete(user)} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="Eliminar Permanentemente">
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                )
                            })}
                            {filteredAndSorted.length === 0 && (
                                <tr>
                                    <td colSpan={7} className="p-12 text-center text-slate-400">
                                        No se encontraron usuarios.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
