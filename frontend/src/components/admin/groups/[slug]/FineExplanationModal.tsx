import React from 'react';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';

interface FineExplanationModalProps {
    fineExplanation: { show: boolean; chargeType: string; amount: number; fullAmount?: number; dueDate: string; daysOverdue: number; fineType: string; fineAmount: number; memberName: string; } | null;
    onClose: () => void;
    groupConfig: any;
}

export default function FineExplanationModal({
    fineExplanation,
    onClose,
    groupConfig
}: FineExplanationModalProps) {
    if (!fineExplanation) return null;

    // Pick the correct fine config based on charge type
    const chargeTypeLower = fineExplanation.chargeType.toLowerCase();
    const isLoan = chargeTypeLower.includes('préstamo') || chargeTypeLower.includes('prestamo') || chargeTypeLower.includes('loan');
    const isAgasajo = chargeTypeLower.includes('agasajo');
    const fineConfig = isLoan
        ? (groupConfig.loans || {})
        : isAgasajo
            ? (groupConfig.agasajo || {})
            : (groupConfig.fees || {});

    return (
        <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4" onClick={onClose}>
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden"
                onClick={e => e.stopPropagation()}
            >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                    <h3 className="text-xl font-black text-slate-800">Detalle de Multa</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-2 hover:bg-white rounded-full transition-all shadow-sm">
                        <X className="w-6 h-6" />
                    </button>
                </div>

                <div className="p-6 space-y-4">
                    <div className="space-y-3">
                        <div className="flex justify-between items-center py-2 border-b border-slate-50">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Miembro</span>
                            <span className="text-sm font-bold text-slate-900">{fineExplanation.memberName}</span>
                        </div>
                        <div className="flex justify-between items-center py-2 border-b border-slate-50">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Tipo de Cargo</span>
                            <span className="text-sm font-bold text-slate-900">{fineExplanation.chargeType}</span>
                        </div>
                        <div className="flex justify-between items-center py-2 border-b border-slate-50">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                {fineExplanation.fullAmount && fineExplanation.fullAmount !== fineExplanation.amount
                                    ? 'Base (Interés)'
                                    : 'Monto Original'}
                            </span>
                            <span className="text-sm font-bold text-slate-900">${Number(fineExplanation.amount).toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between items-center py-2 border-b border-slate-50">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Vencimiento</span>
                            <span className="text-sm font-bold text-slate-900">
                                {new Date(fineExplanation.dueDate).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </span>
                        </div>
                        <div className="flex justify-between items-center py-2 border-b border-slate-50">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Días de Atraso</span>
                            <span className="text-sm font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-100">{fineExplanation.daysOverdue} días</span>
                        </div>
                        <div className="flex justify-between items-center py-2 border-b border-slate-50">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Tipo de Multa</span>
                            <span className="text-sm font-bold text-slate-900">
                                {fineExplanation.fineType === 'fixed' && 'Monto Fijo'}
                                {fineExplanation.fineType === 'percentage_fixed' && 'Porcentaje Fijo'}
                                {fineExplanation.fineType === 'daily_simple' && 'Porcentaje Diario'}
                                {fineExplanation.fineType === 'step_cumulative' && 'Escalonada'}
                            </span>
                        </div>
                    </div>

                    {/* Fine calculation details */}
                    <div className="bg-rose-50 rounded-2xl p-5 border border-rose-100 space-y-3">
                        <div className="flex justify-between items-center border-b border-rose-200/60 pb-2">
                            <span className="text-xs font-black text-rose-800 uppercase tracking-wider">Desglose de Multa</span>
                        </div>

                        <div className="space-y-2">
                            {/* Fixed fine */}
                            {fineExplanation.fineType === 'fixed' && (
                                <div className="flex justify-between text-xs">
                                    <span className="text-rose-600 font-medium">Multa fija:</span>
                                    <span className="font-bold text-rose-700">${parseFloat(fineConfig.fineAmount || 0).toFixed(2)}</span>
                                </div>
                            )}

                            {/* Percentage fixed */}
                            {fineExplanation.fineType === 'percentage_fixed' && (() => {
                                const pct = parseFloat(fineConfig.finePercentage || 0);
                                const result = Number(fineExplanation.amount) * (pct / 100);
                                return (
                                    <div className="flex justify-between text-xs">
                                        <span className="text-rose-600 font-medium">${Number(fineExplanation.amount).toFixed(2)} × {pct}%:</span>
                                        <span className="font-bold text-rose-700">${result.toFixed(2)}</span>
                                    </div>
                                );
                            })()}

                            {/* Daily simple */}
                            {fineExplanation.fineType === 'daily_simple' && (() => {
                                const dailyPct = parseFloat(fineConfig.fineDailyPercentage || 0);
                                const dailyAmount = Number(fineExplanation.amount) * (dailyPct / 100);
                                const total = dailyAmount * fineExplanation.daysOverdue;
                                return (
                                    <>
                                        <div className="flex justify-between text-xs">
                                            <span className="text-rose-600 font-medium">Diario ({dailyPct}%):</span>
                                            <span className="text-rose-700">${Number(fineExplanation.amount).toFixed(2)} × {dailyPct}% = ${dailyAmount.toFixed(2)}/día</span>
                                        </div>
                                        <div className="flex justify-between text-xs">
                                            <span className="text-rose-600 font-medium">Total días:</span>
                                            <span className="font-bold text-rose-700">${dailyAmount.toFixed(2)} × {fineExplanation.daysOverdue} = ${total.toFixed(2)}</span>
                                        </div>
                                    </>
                                );
                            })()}

                            {/* Step cumulative */}
                            {fineExplanation.fineType === 'step_cumulative' && (() => {
                                const initialPct = parseFloat(fineConfig.fineInitialPercentage || 0);
                                const dailyPct = parseFloat(fineConfig.fineDailyPercentageStep || 0);
                                const initialAmount = Number(fineExplanation.amount) * (initialPct / 100);
                                const daysAfterFirst = Math.max(0, fineExplanation.daysOverdue - 1);
                                const dailyAmount = Number(fineExplanation.amount) * (dailyPct / 100);
                                const dailyTotal = dailyAmount * daysAfterFirst;
                                const totalFine = initialAmount + dailyTotal;
                                return (
                                    <>
                                        <div className="flex justify-between text-xs pb-1 border-b border-rose-200/50">
                                            <span className="text-rose-600 font-medium">Multa Inicial ({initialPct}%):</span>
                                            <span className="text-rose-700 font-bold">${initialAmount.toFixed(2)}</span>
                                        </div>
                                        <div className="flex justify-between text-xs pb-1 border-b border-rose-200/50 pt-1">
                                            <span className="text-rose-600 font-medium">Multa Diaria ({dailyPct}%):</span>
                                            <span className="text-rose-700">${dailyAmount.toFixed(2)}/día</span>
                                        </div>
                                        <div className="flex justify-between text-xs pt-1">
                                            <span className="text-rose-600 font-medium">Días adicionales ({daysAfterFirst}):</span>
                                            <span className="text-rose-700 font-bold">${dailyTotal.toFixed(2)}</span>
                                        </div>
                                        <div className="flex justify-between text-sm pt-2 mt-2 bg-rose-100/50 -mx-2 px-2 py-1.5 rounded-lg border border-rose-200/50">
                                            <span className="font-bold text-rose-800">Total Multa:</span>
                                            <span className="font-black text-rose-600">${totalFine.toFixed(2)}</span>
                                        </div>
                                    </>
                                );
                            })()}

                            {fineExplanation.fineType !== 'step_cumulative' && (
                                <div className="flex justify-between text-sm pt-2 border-t border-rose-200 mt-2">
                                    <span className="font-bold text-rose-800">Total Multa:</span>
                                    <span className="font-black text-rose-600">+${Number(fineExplanation.fineAmount).toFixed(2)}</span>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="bg-slate-50 rounded-2xl p-5 border border-slate-100 flex justify-between items-center shadow-sm">
                        <span className="text-sm font-black text-slate-600 uppercase tracking-wide">Total a Pagar</span>
                        <span className="text-2xl font-black text-slate-900 tracking-tight">${((fineExplanation.fullAmount || fineExplanation.amount) + Number(fineExplanation.fineAmount)).toFixed(2)}</span>
                    </div>
                </div>

                <div className="p-6 pt-0">
                    <button
                        onClick={onClose}
                        className="w-full py-3.5 bg-slate-900 text-white font-bold rounded-2xl hover:bg-slate-800 transition-all active:scale-[0.98] shadow-lg shadow-slate-200"
                    >
                        Cerrar
                    </button>
                </div>
            </motion.div>
        </div>
    );
}
