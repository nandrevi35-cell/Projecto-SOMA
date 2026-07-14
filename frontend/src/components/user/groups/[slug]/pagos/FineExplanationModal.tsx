import { motion, AnimatePresence } from 'framer-motion';
import { AlertCircle, X } from 'lucide-react';

interface FineExplanationModalProps {
    explanation: any; // Using any for now to match flexible explanation object structure
    onClose: () => void;
    groupConfig: any;
}

export default function FineExplanationModal({ explanation, onClose, groupConfig }: FineExplanationModalProps) {
    if (!explanation) return null;

    // Config de multa RESUELTA para el tipo de cargo (fee/agasajo/extra pueden diferir).
    const cfg = explanation.config || groupConfig.fees || {};
    const fineType = cfg.fineType;

    return (
        <AnimatePresence>
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4" onClick={onClose}>
                <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-8"
                    onClick={e => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-rose-100 rounded-2xl flex items-center justify-center text-rose-600">
                                <AlertCircle className="w-6 h-6" />
                            </div>
                            <h3 className="text-xl font-black text-slate-900">Detalle de Multa</h3>
                        </div>
                        <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-xl transition-colors">
                            <X className="w-5 h-5 text-slate-400" />
                        </button>
                    </div>

                    <div className="space-y-4">
                        <div className="flex justify-between py-2 border-b border-slate-50">
                            <span className="text-sm text-slate-500 font-bold uppercase tracking-wider">Tipo de Cargo</span>
                            <span className="text-sm font-black text-slate-900">{explanation.chargeType}</span>
                        </div>
                        <div className="flex justify-between py-2 border-b border-slate-50">
                            <span className="text-sm text-slate-500 font-bold uppercase tracking-wider">Monto Original</span>
                            <span className="text-sm font-black text-slate-900">${Number(explanation.amount).toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between py-2 border-b border-slate-50">
                            <span className="text-sm text-slate-500 font-bold uppercase tracking-wider">Vencimiento</span>
                            <span className="text-sm font-black text-slate-900">{new Date(explanation.dueDate).toLocaleDateString()}</span>
                        </div>
                        <div className="flex justify-between py-2 border-b border-slate-50">
                            <span className="text-sm text-slate-500 font-bold uppercase tracking-wider">Días de Atraso</span>
                            <span className="text-sm font-black text-rose-600">{explanation.daysOverdue} días</span>
                        </div>

                        {/* Calculation Breakdown */}
                        <div className="bg-rose-50 rounded-[1.5rem] p-6 mt-4 space-y-4 border border-rose-100">
                            <div className="flex justify-between items-center border-b border-rose-200 pb-2">
                                <span className="text-xs font-black text-rose-700 uppercase tracking-widest">Desglose de Multa</span>
                                <span className="text-[10px] bg-rose-200 text-rose-800 px-2 py-0.5 rounded-full font-black uppercase tracking-tighter">
                                    {fineType === 'fixed' && 'Fija'}
                                    {fineType === 'percentage_fixed' && 'Porcentual'}
                                    {fineType === 'daily_simple' && 'Diaria'}
                                    {fineType === 'step_cumulative' && 'Escalonada'}
                                </span>
                            </div>

                            <div className="space-y-2">
                                {fineType === 'fixed' && (
                                    <div className="flex justify-between text-sm">
                                        <span className="text-rose-600 font-bold">Multa única establecida:</span>
                                        <span className="font-black text-rose-700">${parseFloat(cfg.fineAmount || 0).toFixed(2)}</span>
                                    </div>
                                )}

                                {fineType === 'percentage_fixed' && (() => {
                                    const pct = parseFloat(cfg.finePercentage || 0);
                                    const result = Number(explanation.amount) * (pct / 100);
                                    return (
                                        <div className="flex justify-between text-sm">
                                            <span className="text-rose-600 font-bold">${Number(explanation.amount).toFixed(2)} × {pct}%:</span>
                                            <span className="font-black text-rose-700">${result.toFixed(2)}</span>
                                        </div>
                                    );
                                })()}

                                {fineType === 'daily_simple' && (() => {
                                    const dailyPct = parseFloat(cfg.fineDailyPercentage || 0);
                                    const dailyAmount = Number(explanation.amount) * (dailyPct / 100);
                                    const total = dailyAmount * explanation.daysOverdue;
                                    return (
                                        <div className="space-y-2">
                                            <div className="flex justify-between text-xs">
                                                <span className="text-rose-600">Porcentaje diario: {dailyPct}%</span>
                                                <span className="text-rose-700 font-bold">${dailyAmount.toFixed(2)} / día</span>
                                            </div>
                                            <div className="flex justify-between text-sm pt-2 border-t border-rose-200/50">
                                                <span className="text-rose-600 font-bold">${dailyAmount.toFixed(2)} × {explanation.daysOverdue} días:</span>
                                                <span className="font-black text-rose-700">${total.toFixed(2)}</span>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {fineType === 'step_cumulative' && (() => {
                                    const initialPct = parseFloat(cfg.fineInitialPercentage || 0);
                                    const dailyPct = parseFloat(cfg.fineDailyPercentageStep || 0);
                                    const initialAmount = Number(explanation.amount) * (initialPct / 100);
                                    const daysAfterFirst = Math.max(0, explanation.daysOverdue - 1);
                                    const dailyAmount = Number(explanation.amount) * (dailyPct / 100);
                                    const dailyTotal = dailyAmount * daysAfterFirst;
                                    return (
                                        <div className="space-y-3">
                                            <div className="flex justify-between text-xs">
                                                <span className="text-rose-600">Inscripción Mora ({initialPct}%):</span>
                                                <span className="text-rose-700 font-bold">${initialAmount.toFixed(2)}</span>
                                            </div>
                                            <div className="flex justify-between text-xs">
                                                <span className="text-rose-600">Día extra ({dailyPct}% × {daysAfterFirst} d):</span>
                                                <span className="text-rose-700 font-bold">${dailyTotal.toFixed(2)}</span>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>

                            <div className="flex justify-between items-center pt-4 border-t border-rose-200">
                                <span className="font-black text-rose-800 uppercase tracking-widest">Total Multa</span>
                                <span className="text-2xl font-black text-rose-600">${Number(explanation.fineAmount).toFixed(2)}</span>
                            </div>
                        </div>
                    </div>

                    <button
                        onClick={onClose}
                        className="w-full mt-8 py-4 bg-slate-900 text-white rounded-2xl font-black uppercase tracking-widest hover:bg-slate-800 transition-all active:scale-95 shadow-lg shadow-slate-200"
                    >
                        Entendido
                    </button>
                </motion.div>
            </div>
        </AnimatePresence>
    );
}
