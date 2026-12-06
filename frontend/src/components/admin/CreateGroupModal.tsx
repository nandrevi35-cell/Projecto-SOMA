import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { X, Users, Check, Search, Loader2, PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck } from 'lucide-react';
import { formatMemberName } from '@/lib/memberName';

const ICONS = [
    { name: 'PiggyBank', icon: PiggyBank }, { name: 'Wallet', icon: Wallet }, { name: 'Vault', icon: Vault }, { name: 'Banknote', icon: Banknote },
    { name: 'Home', icon: Home }, { name: 'Car', icon: Car }, { name: 'Building2', icon: Building2 }, { name: 'Landmark', icon: Landmark },
    { name: 'Briefcase', icon: Briefcase }, { name: 'TrendingUp', icon: TrendingUp }, { name: 'PieChart', icon: PieChart }, { name: 'Target', icon: Target },
    { name: 'Diamond', icon: Diamond }, { name: 'Crown', icon: Crown }, { name: 'Award', icon: Award }, { name: 'ShieldCheck', icon: ShieldCheck }
];

interface User {
    id: string;
    first_name: string;
    last_name: string;
    cedula: string;
}

interface CreateGroupModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
}

export default function CreateGroupModal({ isOpen, onClose, onSuccess }: CreateGroupModalProps) {
    const router = useRouter();
    const [step, setStep] = useState(1);
    const [name, setName] = useState('');
    const [cycleYear, setCycleYear] = useState(() => new Date().getFullYear());
    const [selectedIcon, setSelectedIcon] = useState('PiggyBank');
    const [availableUsers, setAvailableUsers] = useState<User[]>([]);
    const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());
    const [loading, setLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setStep(1);
            setName('');
            setCycleYear(new Date().getFullYear());
            setSelectedUsers(new Set());
            fetchUsers();
        }
    }, [isOpen]);

    const fetchUsers = async () => {
        setLoading(true);
        try {
            // Fetch only active users
            const res = await fetch('/api/admin/users?active=true');
            if (res.ok) {
                const data = await res.json();
                // Filter only actve on client if API doesn't support filter, 
                // but assuming endpoint returns list.
                // Assuming data is UserData[], we map to simplified User
                setAvailableUsers(data.filter((u: any) => u.is_active));
            }
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    const handleSubmit = async () => {
        if (!name || !Number.isInteger(cycleYear) || cycleYear < 2000 || cycleYear > 2100) return;
        setSubmitting(true);
        try {
            const res = await fetch('/api/admin/groups', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name,
                    cycleYear,
                    icon: selectedIcon,
                    members: Array.from(selectedUsers)
                })
            });

            if (res.ok) {
                const result = await res.json();
                onSuccess();
                onClose();
                router.push(`/admin/groups/${result.group.slug}?tab=config`);
            } else {
                const error = await res.json();
                toast.error(error.message || error.error || 'No se pudo crear el grupo');
            }
        } catch (error) {
            toast.error('No se pudo crear el grupo');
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
                            <h3 className="font-bold text-lg text-slate-900">Crear Grupo de Ahorro</h3>
                            <button onClick={onClose} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-slate-100">
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>

                        {/* Body */}
                        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                            <div className="space-y-6">
                                <div>
                                    <label className="block text-sm font-bold text-slate-700 mb-2">Nombre del Grupo</label>
                                    <input
                                        autoFocus
                                        type="text"
                                        placeholder="Ej. Ahorro Navideño 2026"
                                        className="w-full text-lg border-b-2 border-slate-200 focus:border-emerald-600 outline-none py-2 px-1 transition-colors bg-transparent placeholder:text-slate-300 font-medium"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                    />
                                </div>

                                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                                    <label htmlFor="group-cycle-year" className="block text-sm font-bold text-emerald-950">Año del ciclo</label>
                                    <p className="mt-1 text-xs text-emerald-800">El grupo comienza en enero y termina en diciembre del mismo año.</p>
                                    <div className="mt-3 flex items-center gap-3">
                                        <span className="text-sm font-semibold text-emerald-900">Enero</span>
                                        <input id="group-cycle-year" type="number" min={2000} max={2100} value={cycleYear} onChange={event => setCycleYear(Number(event.target.value))} className="w-24 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-center font-bold text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500" />
                                        <span className="text-emerald-600">→</span>
                                        <span className="text-sm font-semibold text-emerald-900">Diciembre {cycleYear}</span>
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-sm font-bold text-slate-700 mb-2">Icono del Grupo</label>
                                    <div className="grid grid-cols-4 gap-2 min-[420px]:grid-cols-6 sm:grid-cols-8">
                                        {ICONS.map(({ name, icon: Icon }) => (
                                            <button
                                                key={name}
                                                type="button"
                                                onClick={() => setSelectedIcon(name)}
                                                aria-label={`Icono ${name}`}
                                                aria-pressed={selectedIcon === name}
                                                className={`flex min-h-11 items-center justify-center rounded-xl p-2 transition-all ${selectedIcon === name ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/20 scale-105' : 'bg-slate-50 text-slate-400 hover:bg-slate-100'}`}
                                                title={name}
                                            >
                                                <Icon className="w-5 h-5" />
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div>
                                    <div className="mb-3 flex flex-wrap items-center gap-2">
                                        <label className="block text-sm font-bold text-slate-700">Participantes</label>
                                        <span className="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-bold">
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

                                    <div className="h-64 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50">
                                        {loading ? (
                                            <div className="flex items-center justify-center h-full text-slate-400 gap-2">
                                                <Loader2 className="w-5 h-5 animate-spin" /> Cargando usuarios...
                                            </div>
                                        ) : filteredUsers.length === 0 ? (
                                            <div className="flex items-center justify-center h-full text-slate-400 text-sm">
                                                No se encontraron usuarios activos.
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
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="flex shrink-0 gap-3 border-t border-slate-100 bg-slate-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                            <button onClick={onClose} className="min-h-11 flex-1 rounded-xl px-3 font-bold text-slate-600 transition-colors hover:bg-slate-200/50 sm:flex-none sm:px-5">
                                Cancelar
                            </button>
                            <button
                                onClick={handleSubmit}
                                disabled={!name || !Number.isInteger(cycleYear) || cycleYear < 2000 || cycleYear > 2100 || submitting}
                                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 font-bold text-white shadow-lg shadow-emerald-900/20 hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-6"
                            >
                                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                                Crear Grupo
                            </button>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
}
