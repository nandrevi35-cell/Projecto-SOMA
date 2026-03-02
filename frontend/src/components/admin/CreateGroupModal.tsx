import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Users, Check, Search, Loader2, PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck } from 'lucide-react';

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
    const [step, setStep] = useState(1);
    const [name, setName] = useState('');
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
        if (!name) return;
        setSubmitting(true);
        try {
            const res = await fetch('/api/admin/groups', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name,
                    icon: selectedIcon,
                    members: Array.from(selectedUsers)
                })
            });

            if (res.ok) {
                onSuccess();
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
                <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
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
                        className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl overflow-hidden z-10 flex flex-col max-h-[85vh]"
                    >
                        {/* Header */}
                        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-white shrink-0">
                            <h3 className="font-bold text-lg text-slate-900">Crear Grupo de Ahorro</h3>
                            <button onClick={onClose} className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center transition-colors">
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>

                        {/* Body */}
                        <div className="flex-1 overflow-y-auto p-6">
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

                                <div>
                                    <label className="block text-sm font-bold text-slate-700 mb-2">Icono del Grupo</label>
                                    <div className="grid grid-cols-8 gap-2">
                                        {ICONS.map(({ name, icon: Icon }) => (
                                            <button
                                                key={name}
                                                onClick={() => setSelectedIcon(name)}
                                                className={`p-2 rounded-xl flex items-center justify-center transition-all ${selectedIcon === name ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/20 scale-105' : 'bg-slate-50 text-slate-400 hover:bg-slate-100'}`}
                                                title={name}
                                            >
                                                <Icon className="w-5 h-5" />
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div>
                                    <div className="flex justify-between items-center mb-3">
                                        <label className="block text-sm font-bold text-slate-700">Participantes</label>
                                        <span className="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-bold">
                                            {selectedUsers.size} seleccionados
                                        </span>
                                        <button
                                            onClick={toggleSelectAll}
                                            className="text-xs font-bold text-emerald-600 hover:text-emerald-700 hover:underline"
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

                                    <div className="border border-slate-200 rounded-xl overflow-hidden h-64 overflow-y-auto bg-slate-50">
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
                                                    <div
                                                        key={user.id}
                                                        onClick={() => toggleUser(user.id)}
                                                        className={`p-3 flex items-center justify-between cursor-pointer hover:bg-white transition-colors ${selectedUsers.has(user.id) ? 'bg-white' : ''}`}
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${selectedUsers.has(user.id) ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                                                                {user.first_name[0]}{user.last_name[0]}
                                                            </div>
                                                            <div>
                                                                <p className={`text-sm font-medium ${selectedUsers.has(user.id) ? 'text-emerald-900' : 'text-slate-700'}`}>
                                                                    {user.first_name} {user.last_name}
                                                                </p>
                                                                <p className="text-[10px] text-slate-400">{user.cedula}</p>
                                                            </div>
                                                        </div>
                                                        {selectedUsers.has(user.id) && <Check className="w-4 h-4 text-emerald-600" />}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-3 shrink-0">
                            <button onClick={onClose} className="px-5 py-2.5 text-slate-600 font-bold hover:bg-slate-200/50 rounded-xl transition-colors">
                                Cancelar
                            </button>
                            <button
                                onClick={handleSubmit}
                                disabled={!name || submitting}
                                className="px-6 py-2.5 bg-emerald-600 text-white font-bold rounded-xl hover:bg-emerald-700 shadow-lg shadow-emerald-900/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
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
