
import React, { useState } from 'react';
import { Trash2, AlertCircle, X, Check, Calendar } from 'lucide-react';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'framer-motion';

import ConfirmationModal from '@/components/ui/ConfirmationModal';

interface DeleteFeesModalProps {
    isOpen: boolean;
    onClose: () => void;
    onDelete: (selectedMonths: string[], types: string[]) => Promise<void>;
    groupName: string;
    availableMonths: string[];
}

// Conceptos que este botón puede borrar (solo los que no tienen pagos). Préstamos,
// multas y actividades nunca se borran desde aquí.
const CONCEPTS = [
    { type: 'fee', label: 'Cuota de ahorro' },
    { type: 'agasajo', label: 'Agasajo' },
    { type: 'adminFee', label: 'Gestión' },
];

export default function DeleteFeesModal({ isOpen, onClose, onDelete, groupName, availableMonths }: DeleteFeesModalProps) {
    const [selectedMonths, setSelectedMonths] = useState<Set<string>>(new Set());
    const [types, setTypes] = useState<Set<string>>(new Set(CONCEPTS.map((c) => c.type)));
    const [loading, setLoading] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    if (!isOpen) return null;

    const toggleMonth = (month: string) => {
        const newSet = new Set(selectedMonths);
        if (newSet.has(month)) {
            newSet.delete(month);
        } else {
            newSet.add(month);
        }
        setSelectedMonths(newSet);
    };

    const toggleType = (type: string) => {
        const next = new Set(types);
        if (next.has(type)) next.delete(type); else next.add(type);
        setTypes(next);
    };
    const typeLabels = CONCEPTS.filter((c) => types.has(c.type)).map((c) => c.label.toLowerCase());
    const typesText = typeLabels.length > 1
        ? `${typeLabels.slice(0, -1).join(', ')} y ${typeLabels[typeLabels.length - 1]}`
        : typeLabels[0] || '';

    // Helper to format month for display (YYYY-MM -> "Enero 2026")
    const formatMonthDisplay = (yyyyMm: string) => {
        if (!yyyyMm) return '';
        const [year, month] = yyyyMm.split('-');
        const date = new Date(parseInt(year), parseInt(month) - 1);
        return date.toLocaleString('es-ES', { month: 'long', year: 'numeric' });
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (selectedMonths.size === 0) {
            toast.error('Por favor selecciona al menos un mes');
            return;
        }
        if (types.size === 0) {
            toast.error('Elige al menos un concepto');
            return;
        }
        setShowConfirm(true);
    };

    const handleConfirmDelete = async () => {
        setLoading(true);
        try {
            await onDelete(Array.from(selectedMonths), Array.from(types));
            setShowConfirm(false);
            onClose();
            setSelectedMonths(new Set());
        } catch (error) {
            console.error('Error in modal submit:', error);
        } finally {
            setLoading(false);
        }
    };

    return (
        <>
            <AnimatePresence>
                <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center p-4" key="delete-fees-modal-container">
                    {/* Backdrop */}
                    <motion.div
                        key="backdrop"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
                        onClick={onClose}
                    />

                    {/* Modal - Widened to match GenerateFeesModal */}
                    <motion.div
                        key="modal"
                        initial={{ scale: 0.95, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.95, opacity: 0 }}
                        className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] font-sans"
                    >
                        <div className="absolute top-4 right-4 z-10">
                            <button
                                onClick={onClose}
                                className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors"
                            >
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="flex flex-col items-center text-center p-8 pb-0">
                            <div className="w-16 h-16 bg-rose-50 rounded-2xl flex items-center justify-center text-rose-500 mb-4 shadow-sm border border-rose-100">
                                <Trash2 className="w-8 h-8" />
                            </div>
                            <h3 className="text-2xl font-black text-slate-900 tracking-tight">
                                Eliminar Cuotas
                            </h3>
                            <p className="text-slate-500 mt-2 font-medium max-w-lg">
                                Elige qué conceptos y de qué meses. Solo se borran los que todavía no tienen pagos.
                            </p>
                        </div>

                        <form onSubmit={handleSubmit} className="flex-1 overflow-hidden flex flex-col p-8 pt-6 space-y-6">
                            <fieldset className="text-left">
                                <legend className="text-sm font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Qué borrar</legend>
                                <div className="flex flex-wrap gap-2">
                                    {CONCEPTS.map((c) => {
                                        const on = types.has(c.type);
                                        return (
                                            <button
                                                key={c.type}
                                                type="button"
                                                aria-pressed={on}
                                                onClick={() => toggleType(c.type)}
                                                className={`min-h-11 inline-flex items-center gap-2 px-4 rounded-xl border text-sm font-bold transition-colors ${on ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'}`}
                                            >
                                                <span className={`w-5 h-5 rounded-lg border-2 flex items-center justify-center ${on ? 'bg-rose-500 border-rose-500' : 'border-slate-300'}`}>
                                                    {on && <Check className="w-3 h-3 text-white" />}
                                                </span>
                                                {c.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </fieldset>
                            <div className="space-y-2 text-left flex-1 overflow-hidden flex flex-col">
                                <div className="flex items-center justify-between mb-2 px-1">
                                    <label className="text-sm font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                                        <Calendar className="w-4 h-4" />
                                        Meses a Eliminar ({selectedMonths.size})
                                    </label>
                                    {selectedMonths.size > 0 && (
                                        <button type="button" onClick={() => setSelectedMonths(new Set())} className="text-[10px] font-black uppercase tracking-wider text-rose-500 hover:text-rose-700 bg-rose-50 px-3 py-1 rounded-lg transition-colors">
                                            Limpiar Selección
                                        </button>
                                    )}
                                </div>

                                <div className="bg-slate-50 rounded-2xl p-5 border border-slate-100 flex-1 overflow-y-auto">
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                        {availableMonths.length > 0 ? (
                                            availableMonths.map((month) => (
                                                <div
                                                    key={month}
                                                    onClick={() => toggleMonth(month)}
                                                    className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer transition-all border ${selectedMonths.has(month)
                                                        ? 'bg-rose-50 border-rose-200 shadow-sm'
                                                        : 'bg-white border-slate-200 hover:border-slate-300'
                                                        }`}
                                                >
                                                    <div className={`w-5 h-5 rounded-lg border-2 flex items-center justify-center transition-colors shrink-0 ${selectedMonths.has(month)
                                                        ? 'bg-rose-500 border-rose-500'
                                                        : 'border-slate-300'
                                                        }`}>
                                                        {selectedMonths.has(month) && <Check className="w-3 h-3 text-white" />}
                                                    </div>
                                                    <span className={`text-sm font-bold capitalize ${selectedMonths.has(month) ? 'text-rose-700' : 'text-slate-600'}`}>
                                                        {formatMonthDisplay(month)}
                                                    </span>
                                                </div>
                                            ))
                                        ) : (
                                            <div className="col-span-full text-center py-12 text-slate-400 font-bold bg-white rounded-xl border border-dashed border-slate-200">
                                                <p>No hay meses con cuotas para eliminar</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="p-4 bg-amber-50 rounded-xl flex gap-3 text-amber-800 text-sm font-bold border border-amber-100/50">
                                <AlertCircle className="w-5 h-5 shrink-0 text-amber-600" />
                                <p>
                                    Se borra {typesText || 'nada'} sin pagos de los meses elegidos. Préstamos, multas, actividades y lo que ya tiene un pago no se tocan.
                                </p>
                            </div>

                            <div className="flex gap-4 pt-2">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="flex-1 py-3.5 px-4 rounded-2xl font-bold text-slate-500 hover:text-slate-700 hover:bg-slate-50 transition-colors"
                                    disabled={loading}
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={loading || selectedMonths.size === 0 || types.size === 0}
                                    className="flex-1 py-3.5 px-4 bg-slate-900 hover:bg-black text-white rounded-2xl font-black shadow-xl shadow-slate-900/20 transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                >
                                    {loading ? (
                                        <span className="animate-spin w-5 h-5 border-2 border-white/30 border-t-white rounded-full" />
                                    ) : (
                                        <>
                                            <Trash2 className="w-5 h-5" />
                                            Eliminar
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </motion.div>
                </div>
            </AnimatePresence>

            <ConfirmationModal
                isOpen={showConfirm}
                onClose={() => setShowConfirm(false)}
                onConfirm={handleConfirmDelete}
                title="Confirmar Eliminación"
                message={`Se eliminará ${typesText} SIN pagos de ${selectedMonths.size === 1 ? 'el mes seleccionado' : `los ${selectedMonths.size} meses seleccionados`}. Lo que ya tiene un pago registrado, los préstamos, las multas y las actividades no se tocan. Esta acción es irreversible.`}
                type="danger"
                confirmText="Sí, Eliminar"
                loading={loading}
            />
        </>
    );
}
