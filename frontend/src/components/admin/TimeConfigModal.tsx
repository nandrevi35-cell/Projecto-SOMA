import React, { useState } from 'react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { Clock, Save, RotateCcw, X } from 'lucide-react';
import { useTime } from '@/context/TimeContext';
import PremiumDatePicker from '@/components/ui/PremiumDatePicker';
import PremiumTimeInput from '@/components/ui/PremiumTimeInput';

interface TimeConfigModalProps {
    isOpen: boolean;
    onClose: () => void;
}

export default function TimeConfigModal({ isOpen, onClose }: TimeConfigModalProps) {
    const { currentTime, isSimulated, setTime } = useTime();
    const [stagedDate, setStagedDate] = useState<string>('');
    const [stagedTime, setStagedTime] = useState<string>('');
    const [message, setMessage] = useState<{ text: string, type: 'success' | 'error' } | null>(null);

    const handleApply = async () => {
        if (!stagedDate) {
            setMessage({ text: 'Selecciona una fecha primero', type: 'error' });
            return;
        }
        const timeStr = stagedTime || '12:00';
        const combined = new Date(`${stagedDate}T${timeStr}:00`);

        if (isNaN(combined.getTime())) {
            setMessage({ text: 'Fecha/hora inválida', type: 'error' });
            return;
        }

        await setTime(combined);
        setMessage({ text: 'Tiempo simulado establecido', type: 'success' });
        setTimeout(() => {
            setMessage(null);
            onClose();
        }, 1500);
    };

    const handleReset = async () => {
        await setTime(null);
        setStagedDate('');
        setStagedTime('');
        setMessage({ text: 'Tiempo restaurado a la realidad', type: 'success' });
        setTimeout(() => {
            setMessage(null);
            onClose();
        }, 1500);
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="soma-sheet fixed inset-0 z-[60] flex items-center justify-center p-4">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm"
                    />
                    <motion.div
                        initial={{ scale: 0.95, opacity: 0, y: 20 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.95, opacity: 0, y: 20 }}
                        className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl z-10"
                    >
                        {/* Header */}
                        <div className="bg-white px-8 py-6 border-b border-slate-100 flex justify-between items-center rounded-t-3xl">
                            <h3 className="font-black text-2xl text-slate-800 flex items-center gap-3 tracking-tight">
                                <Clock className="w-6 h-6 text-emerald-600" />
                                Configurar Reloj
                            </h3>
                            <button onClick={onClose} className="w-10 h-10 rounded-full bg-slate-50 flex items-center justify-center hover:bg-slate-100 transition-colors">
                                <X className="w-5 h-5 text-slate-500" />
                            </button>
                        </div>

                        <div className="p-8 rounded-b-3xl">
                            {/* Current Time Display */}
                            <div className="bg-slate-50 rounded-2xl p-8 mb-8 border border-slate-200 text-center relative overflow-hidden">
                                <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
                                    <Clock className="w-32 h-32" />
                                </div>
                                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-2">Hora Actual del Sistema</p>
                                <div className="text-5xl font-mono font-black text-slate-900 tracking-tighter mb-2">
                                    {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }).toLowerCase()}
                                </div>
                                <div className="text-sm font-bold text-slate-500 capitalize">
                                    {currentTime.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                                </div>
                                {isSimulated && (
                                    <div className="mt-4 inline-flex items-center gap-2 bg-amber-100 text-amber-700 px-3 py-1 rounded-full text-[10px] font-black border border-amber-200 uppercase tracking-wider">
                                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                                        Tiempo Simulado Activo
                                    </div>
                                )}
                            </div>

                            {/* Inputs */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
                                <div>
                                    <PremiumDatePicker
                                        label="Nueva Fecha"
                                        value={stagedDate}
                                        onChange={setStagedDate}
                                    />
                                </div>
                                <div>
                                    <PremiumTimeInput
                                        label="Nueva Hora"
                                        value={stagedTime}
                                        onChange={setStagedTime}
                                    />
                                </div>
                            </div>

                            {/* Actions */}
                            <div className="space-y-3">
                                <button
                                    onClick={handleApply}
                                    disabled={!stagedDate}
                                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-colors shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2"
                                >
                                    <Save className="w-4 h-4" />
                                    Aplicar Cambios
                                </button>

                                {isSimulated && (
                                    <button
                                        onClick={handleReset}
                                        className="w-full py-3 bg-white hover:bg-slate-50 text-slate-600 font-bold rounded-xl transition-colors border border-slate-200 flex items-center justify-center gap-2"
                                    >
                                        <RotateCcw className="w-4 h-4" />
                                        Restaurar Tiempo Real
                                    </button>
                                )}
                            </div>

                            {/* Feedback Message */}
                            <AnimatePresence>
                                {message && (
                                    <motion.div
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        exit={{ opacity: 0, height: 0 }}
                                        className={`mt-4 text-center text-sm font-medium ${message.type === 'success' ? 'text-emerald-600' : 'text-red-500'}`}
                                    >
                                        {message.text}
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
}
