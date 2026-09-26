"use client";

import React, { useState, useMemo } from 'react';
import { X, UserPlus, Calendar, Check, Users } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatMemberName } from '@/lib/memberName';

interface Member {
    id: string;
    first_name: string;
    last_name: string;
    cedula: string;
}

interface GenerateFeesModalProps {
    isOpen: boolean;
    onClose: () => void;
    members: Member[];
    onGenerate: (selectedMembers: string[], selectedMonths: string[]) => void;
    frequency: 'monthly' | 'weekly';
    existingCharges?: any[]; // Array of { user_id, period, type }
    currentDate?: Date;
}

export default function GenerateFeesModal({ isOpen, onClose, members, onGenerate, frequency, existingCharges = [], currentDate }: GenerateFeesModalProps) {
    const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
    const [selectedMonths, setSelectedMonths] = useState<Set<string>>(new Set());
    const [selectAllMembers, setSelectAllMembers] = useState(false);

    // Helper to check if a member already has charges for ANY of the selected months
    const getExistingStatus = (memberId: string) => {
        const memberCharges = existingCharges.filter(c => c.user_id === memberId);
        if (memberCharges.length === 0) return null;

        // Check against selected months
        const monthsWithCharges = selectedMonths.size > 0
            ? Array.from(selectedMonths).filter(month => memberCharges.some(c => c.period === month))
            : [];

        return {
            total: memberCharges.length,
            matchingSelected: monthsWithCharges.length
        };
    };

    // Helper to check if a month already has charges for ANY selected members
    const getMonthExistingStatus = (monthKey: string) => {
        const monthCharges = existingCharges.filter(c => c.period === monthKey);
        if (monthCharges.length === 0) return null;

        const membersWithCharges = selectedMembers.size > 0
            ? Array.from(selectedMembers).filter(memberId => monthCharges.some(c => c.user_id === memberId))
            : [];

        return {
            total: monthCharges.length,
            matchingSelected: membersWithCharges.length
        };
    };

    // Generate months for selection (start from currentDate or now)
    const availableMonths = useMemo(() => {
        const months = [];
        const now = currentDate ? new Date(currentDate) : new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();

        // Generate current month + next 11 months? 
        // OR if simulating past, maybe we want to see THAT past month and forward?
        // User said "estoy simulando estar en enero... no le puedo asignar". 
        // So we should start from the simulated date.

        for (let i = 0; i < 12; i++) {
            const date = new Date(currentYear, currentMonth + i, 1);
            const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            const label = date.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
            months.push({ key, label: label.charAt(0).toUpperCase() + label.slice(1) });
        }
        return months;
    }, [currentDate]);

    const toggleMember = (id: string) => {
        const newSet = new Set(selectedMembers);
        if (newSet.has(id)) {
            newSet.delete(id);
        } else {
            newSet.add(id);
        }
        setSelectedMembers(newSet);
        setSelectAllMembers(newSet.size === members.length);
    };

    const toggleAllMembers = () => {
        if (selectAllMembers) {
            setSelectedMembers(new Set());
            setSelectAllMembers(false);
        } else {
            setSelectedMembers(new Set(members.map(m => m.id)));
            setSelectAllMembers(true);
        }
    };

    const toggleMonth = (key: string) => {
        const newSet = new Set(selectedMonths);
        if (newSet.has(key)) {
            newSet.delete(key);
        } else {
            newSet.add(key);
        }
        setSelectedMonths(newSet);
    };

    const handleGenerate = () => {
        if (selectedMembers.size === 0 || selectedMonths.size === 0) return;
        onGenerate(Array.from(selectedMembers), Array.from(selectedMonths));
        // Reset state
        setSelectedMembers(new Set());
        setSelectedMonths(new Set());
        setSelectAllMembers(false);
        onClose();
    };

    const totalFees = selectedMembers.size * selectedMonths.size;

    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                onClick={onClose}
            >
                <motion.div
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                    className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col font-sans"
                >
                    {/* Header */}
                    <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                        <div>
                            <h2 className="text-xl font-black text-slate-800">Generar Cuotas</h2>
                            <p className="text-sm font-bold text-slate-400 mt-1">Selecciona miembros y periodos</p>
                        </div>
                        <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-2 rounded-full hover:bg-white transition-all shadow-sm">
                            <X className="w-6 h-6" />
                        </button>
                    </div>

                    {/* Content */}
                    <div className="flex-1 overflow-y-auto p-6">
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            {/* Members Selection */}
                            <div className="bg-slate-50 rounded-2xl p-5 border border-slate-100">
                                <div className="flex items-center justify-between mb-4">
                                    <h3 className="font-black text-slate-700 flex items-center gap-2 text-sm uppercase tracking-wide">
                                        <Users className="w-4 h-4 text-slate-400" />
                                        Miembros ({selectedMembers.size})
                                    </h3>
                                    <button
                                        onClick={toggleAllMembers}
                                        className="text-[10px] font-black uppercase tracking-wider text-emerald-600 hover:text-emerald-700 px-3 py-1.5 bg-emerald-50 rounded-lg hover:bg-emerald-100 transition-colors border border-emerald-100"
                                    >
                                        {selectAllMembers ? 'Deseleccionar' : 'Todos'}
                                    </button>
                                </div>
                                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2">
                                    {members.map((member) => (
                                        <div
                                            key={member.id}
                                            onClick={() => toggleMember(member.id)}
                                            className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-all border ${selectedMembers.has(member.id)
                                                ? 'bg-emerald-50 border-emerald-200 shadow-sm'
                                                : 'bg-white border-slate-200 hover:border-slate-300'
                                                }`}
                                        >
                                            <div className={`w-5 h-5 rounded-lg border-2 flex items-center justify-center transition-colors ${selectedMembers.has(member.id)
                                                ? 'bg-emerald-500 border-emerald-500'
                                                : 'border-slate-300'
                                                }`}>
                                                {selectedMembers.has(member.id) && <Check className="w-3 h-3 text-white" />}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="font-bold text-sm text-slate-700 truncate">
                                                        {formatMemberName(member)}
                                                    </div>
                                                    {(() => {
                                                        const status = getExistingStatus(member.id);
                                                        if (!status) return null;
                                                        if (selectedMonths.size > 0 && status.matchingSelected === selectedMonths.size) {
                                                            return <span className="text-[9px] font-black px-2 py-0.5 bg-slate-200 text-slate-500 rounded-full uppercase tracking-wider">Ya generadas</span>;
                                                        }
                                                        if (status.matchingSelected > 0) {
                                                            return <span className="text-[9px] font-black px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full uppercase tracking-wider">{status.matchingSelected} existen</span>;
                                                        }
                                                        return <span className="text-[9px] font-black px-2 py-0.5 bg-slate-100 text-slate-400 rounded-full uppercase tracking-wider">Otras</span>;
                                                    })()}
                                                </div>
                                                <div className="text-[10px] font-bold text-slate-400">{member.cedula}</div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Months Selection */}
                            <div className="bg-slate-50 rounded-2xl p-5 border border-slate-100">
                                <h3 className="font-black text-slate-700 flex items-center gap-2 mb-4 text-sm uppercase tracking-wide">
                                    <Calendar className="w-4 h-4 text-slate-400" />
                                    Periodos ({selectedMonths.size})
                                </h3>
                                <div className="grid grid-cols-2 gap-2 max-h-[300px] overflow-y-auto pr-2">
                                    {availableMonths.map((month) => (
                                        <div
                                            key={month.key}
                                            onClick={() => toggleMonth(month.key)}
                                            className={`flex items-center gap-2 p-3 rounded-xl cursor-pointer transition-all border ${selectedMonths.has(month.key)
                                                ? 'bg-emerald-50 border-emerald-200 shadow-sm'
                                                : 'bg-white border-slate-200 hover:border-slate-300'
                                                }`}
                                        >
                                            <div className={`w-5 h-5 rounded-lg border-2 flex items-center justify-center transition-colors ${selectedMonths.has(month.key)
                                                ? 'bg-emerald-500 border-emerald-500'
                                                : 'border-slate-300'
                                                }`}>
                                                {selectedMonths.has(month.key) && <Check className="w-3 h-3 text-white" />}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <span className="text-sm font-bold text-slate-700 capitalize flex items-center justify-between gap-1">
                                                    {month.label}
                                                    {(() => {
                                                        const status = getMonthExistingStatus(month.key);
                                                        if (!status) return null;
                                                        if (selectedMembers.size > 0 && status.matchingSelected === selectedMembers.size) {
                                                            return <Check className="w-3 h-3 text-emerald-500" />;
                                                        }
                                                        if (status.matchingSelected > 0) {
                                                            return <span className="text-[9px] font-black text-amber-500">({status.matchingSelected})</span>;
                                                        }
                                                        return null;
                                                    })()}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Footer */}
                    <div className="p-6 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
                        <div className="text-sm text-slate-500 font-bold">
                            Total: <span className="text-slate-900 font-black">{totalFees}</span> registros
                        </div>
                        <div className="flex gap-3">
                            <button
                                onClick={onClose}
                                className="px-6 py-3 text-slate-500 font-bold hover:bg-white hover:text-slate-700 rounded-2xl transition-all hover:shadow-sm"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleGenerate}
                                disabled={totalFees === 0}
                                className={`px-6 py-3 rounded-2xl font-black flex items-center gap-2 transition-all shadow-xl ${totalFees > 0
                                    ? 'bg-slate-900 hover:bg-black text-white shadow-slate-900/20 active:scale-[0.98]'
                                    : 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                                    }`}
                            >
                                <UserPlus className="w-5 h-5" />
                                Generar Cuotas
                            </button>
                        </div>
                    </div>
                </motion.div>
            </motion.div>
        </AnimatePresence>
    );
}
