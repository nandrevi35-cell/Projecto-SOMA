import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, ArrowUpCircle, ArrowDownCircle, Info, Calculator } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';

interface Movement {
    id: string;
    type: 'in' | 'out';
    amount: string;
    paid_amount: string;
    description: string;
    date: string;
    period: string;
}

interface LiquidityDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    groupId: string;
    period: string; // YYYY-MM
    officialCapital: number;
    monthLabel: string;
}

export default function LiquidityDetailModal({
    isOpen,
    onClose,
    groupId,
    period,
    officialCapital,
    monthLabel
}: LiquidityDetailModalProps) {
    const [movements, setMovements] = useState<Movement[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [description, setDescription] = useState('');
    const [amount, setAmount] = useState('');
    const [type, setType] = useState<'in' | 'out'>('out');
    const [payingId, setPayingId] = useState<string | null>(null);
    const [payValue, setPayValue] = useState('');

    useEffect(() => {
        console.log('LiquidityDetailModal mounted, isOpen:', isOpen);
    }, [isOpen]);

    useEffect(() => {
        if (isOpen && groupId && period) {
            fetchMovements();
        }
    }, [isOpen, groupId, period]);

    const fetchMovements = async () => {
        setIsLoading(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/liquidity/movements?period=${period}`);
            if (!res.ok) throw new Error('Failed to fetch');
            const data = await res.json();
            setMovements(data);
        } catch (err) {
            console.error(err);
            toast.error('No se pudieron cargar los movimientos');
        } finally {
            setIsLoading(false);
        }
    };

    const handleAddMovement = async (e: React.FormEvent) => {
        e.preventDefault();
        const numericAmount = parseFloat(amount);
        if (!description || isNaN(numericAmount) || numericAmount <= 0) {
            toast.error('Por favor completa todos los campos correctamente');
            return;
        }

        setIsSaving(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/liquidity/movements`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type,
                    amount: Number(amount),
                    description,
                    period,
                    date: new Date().toISOString()
                })
            });

            if (!res.ok) throw new Error('Failed to save');

            toast.success('Movimiento registrado');
            setDescription('');
            setAmount('');
            fetchMovements();
        } catch (err) {
            console.error(err);
            toast.error('Error al guardar el movimiento');
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('¿Estás seguro de eliminar este movimiento?')) return;

        try {
            const res = await fetch(`/api/admin/groups/liquidity/movements/${id}`, {
                method: 'DELETE'
            });
            if (!res.ok) throw new Error('Failed');
            toast.success('Movimiento eliminado');
            fetchMovements();
        } catch (err) {
            console.error(err);
            toast.error('Error al eliminar');
        }
    };

    const handlePay = async (id: string) => {
        setIsSaving(true);
        try {
            const res = await fetch(`/api/admin/groups/liquidity/movements/${id}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ amount: parseFloat(payValue) || 0 })
            });

            if (!res.ok) throw new Error('Failed to pay');

            toast.success('Pago registrado');
            setPayingId(null);
            setPayValue('');
            fetchMovements();
        } catch (err) {
            console.error(err);
            toast.error('Error al registrar el pago');
        } finally {
            setIsSaving(false);
        }
    };

    const totalIn = movements.filter(m => m.type === 'in').reduce((acc, m) => acc + Number(m.amount), 0);
    const totalOut = movements.filter(m => m.type === 'out').reduce((acc, m) => acc + Number(m.amount), 0);
    const totalPaid = movements.filter(m => m.type === 'out').reduce((acc, m) => acc + Number(m.paid_amount), 0);

    // El impacto real es el total de entradas menos lo que falta por pagar de las salidas
    const netMovements = totalIn - (totalOut - totalPaid);
    const adjustedTotal = officialCapital + netMovements;

    const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4" onClick={onClose}>
            <style jsx global>{`
                input[type='number']::-webkit-inner-spin-button,
                input[type='number']::-webkit-outer-spin-button {
                    -webkit-appearance: none;
                    margin: 0;
                }
                input[type='number'] {
                    -moz-appearance: textfield;
                }
            `}</style>
            <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                transition={{ duration: 0.2 }}
                className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="p-8 border-b border-slate-100 flex justify-between items-center bg-gradient-to-r from-slate-50 to-white">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
                            <Calculator className="w-6 h-6 text-white" />
                        </div>
                        <div>
                            <h3 className="text-2xl font-black text-slate-800 tracking-tighter">Detalle de Capital</h3>
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">{monthLabel}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-2.5 hover:bg-white rounded-full transition-all shadow-sm border border-transparent hover:border-slate-100">
                        <X className="w-6 h-6" />
                    </button>
                </div>

                <div className="p-8 overflow-y-auto custom-scrollbar flex-1 space-y-8">
                    {/* Official Balance Section */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-slate-900 rounded-3xl p-6 text-white relative overflow-hidden shadow-xl">
                            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 blur-3xl rounded-full" />
                            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400 mb-1">Capital Oficial</p>
                            <p className="text-3xl font-black tracking-tighter">{fmt(officialCapital)}</p>
                            <p className="text-[10px] text-slate-400 mt-2 flex items-center gap-1.5">
                                <Info className="w-3 h-3" /> Basado en aportes y préstamos
                            </p>
                        </div>
                        <div className="bg-white border-2 border-slate-100 rounded-3xl p-6 relative overflow-hidden flex flex-col justify-center">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Saldo Ajustado (con movimientos)</p>
                            <p className={`text-3xl font-black tracking-tighter ${adjustedTotal >= 0 ? 'text-slate-800' : 'text-rose-600'}`}>
                                {fmt(adjustedTotal)}
                            </p>
                            <div className="flex items-center gap-3 mt-2">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${netMovements >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                                    {netMovements >= 0 ? '+' : ''}{fmt(netMovements)} en ajustes
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Form Section */}
                    <div className="bg-slate-50 rounded-[2rem] p-6 border border-slate-100">
                        <h4 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                            <Plus className="w-3.5 h-3.5" /> Registrar Nuevo Movimiento
                        </h4>
                        <form onSubmit={handleAddMovement} className="grid grid-cols-1 md:grid-cols-12 gap-3">
                            <div className="md:col-span-5">
                                <input
                                    type="text"
                                    placeholder="Descripción (ej. Compra de suministros)"
                                    value={description}
                                    onChange={e => setDescription(e.target.value)}
                                    className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all font-medium"
                                />
                            </div>
                            <div className="md:col-span-3">
                                <div className="relative">
                                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold">$</span>
                                    <input
                                        type="number"
                                        step="0.01"
                                        placeholder="0.00"
                                        value={amount}
                                        onChange={e => setAmount(e.target.value)}
                                        className="w-full pl-8 pr-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all font-bold"
                                    />
                                </div>
                            </div>
                            <div className="md:col-span-2">
                                <select
                                    value={type}
                                    onChange={e => setType(e.target.value as 'in' | 'out')}
                                    className="w-full px-3 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all font-bold text-slate-700"
                                >
                                    <option value="out">Egreso</option>
                                    <option value="in">Ingreso</option>
                                </select>
                            </div>
                            <div className="md:col-span-2">
                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    className={`w-full h-full text-white font-black rounded-xl transition-all shadow-lg active:scale-95 disabled:opacity-50 flex items-center justify-center ${type === 'in'
                                        ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                                        : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/20'
                                        }`}
                                >
                                    {isSaving ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : 'Añadir'}
                                </button>
                            </div>
                        </form>
                    </div>

                    {/* Movements List */}
                    <div className="space-y-4">
                        <h4 className="text-xs font-black text-slate-400 uppercase tracking-widest px-2 flex justify-between items-center">
                            <span>Movimientos Independientes del Mes</span>
                            <span className="text-[10px] font-bold lowercase italic">* No afectan la contabilidad oficial</span>
                        </h4>

                        <div className="space-y-2">
                            {isLoading ? (
                                <div className="py-12 flex flex-col items-center gap-3 opacity-30">
                                    <div className="w-8 h-8 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                                    <p className="text-sm font-bold">Cargando movimientos...</p>
                                </div>
                            ) : movements.length === 0 ? (
                                <div className="py-12 bg-slate-50/50 rounded-3xl border-2 border-dashed border-slate-100 flex flex-col items-center gap-3">
                                    <Info className="w-8 h-8 text-slate-300" />
                                    <p className="text-sm font-bold text-slate-400">No hay movimientos registrados para este mes.</p>
                                </div>
                            ) : (
                                movements.map((m) => {
                                    const amountVal = Number(m.amount);
                                    const paidVal = Number(m.paid_amount);
                                    const isCompleted = paidVal >= amountVal;
                                    const pendingVal = amountVal - paidVal;

                                    return (
                                        <div key={m.id} className="group flex flex-col gap-2 p-4 bg-white border border-slate-100 rounded-2xl hover:border-slate-200 hover:shadow-md transition-all">
                                            <div className="flex items-center gap-4">
                                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${m.type === 'in' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                                                    {m.type === 'in' ? <ArrowUpCircle className="w-5 h-5" /> : <ArrowDownCircle className="w-5 h-5" />}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <p className="font-bold text-slate-800 truncate">{m.description}</p>
                                                        {m.type === 'out' && (
                                                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${isCompleted ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                                                {isCompleted ? 'Pagado' : 'Pendiente'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                                        {new Date(m.date).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' })}
                                                    </p>
                                                </div>
                                                <div className="text-right flex flex-col items-end">
                                                    <span className={`text-lg font-black tracking-tight ${m.type === 'in' ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                        {m.type === 'in' ? '+' : '-'}${amountVal.toFixed(2)}
                                                    </span>
                                                    {m.type === 'out' && paidVal > 0 && !isCompleted && (
                                                        <span className="text-[10px] font-bold text-slate-400">Pagado: ${paidVal.toFixed(2)}</span>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-1">
                                                    {m.type === 'out' && !isCompleted && (
                                                        <button
                                                            onClick={() => {
                                                                if (payingId === m.id) setPayingId(null);
                                                                else {
                                                                    setPayingId(m.id);
                                                                    setPayValue('');
                                                                }
                                                            }}
                                                            className={`p-2 rounded-xl transition-all font-black text-[10px] uppercase tracking-widest border-2 ${payingId === m.id ? 'bg-slate-800 border-slate-800 text-white' : 'border-slate-100 text-slate-400 hover:border-slate-300 hover:text-slate-600'}`}
                                                        >
                                                            Pagar
                                                        </button>
                                                    )}
                                                    <button
                                                        onClick={() => handleDelete(m.id)}
                                                        className="p-2.5 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-all opacity-0 group-hover:opacity-100"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Payment Action Area */}
                                            <AnimatePresence>
                                                {payingId === m.id && (
                                                    <motion.div
                                                        initial={{ height: 0, opacity: 0 }}
                                                        animate={{ height: 'auto', opacity: 1 }}
                                                        exit={{ height: 0, opacity: 0 }}
                                                        className="overflow-hidden"
                                                    >
                                                        <div className="mt-2 pt-4 border-t border-slate-50 flex items-center justify-between gap-4">
                                                            <div className="flex-1 flex items-center gap-3">
                                                                <div className="relative flex-1 max-w-[180px]">
                                                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">$</span>
                                                                    <input
                                                                        type="number"
                                                                        value={payValue}
                                                                        onChange={e => setPayValue(e.target.value)}
                                                                        placeholder={pendingVal.toFixed(2)}
                                                                        className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold focus:outline-none focus:border-emerald-500"
                                                                        autoFocus
                                                                    />
                                                                </div>
                                                                <p className="text-[10px] text-slate-400 font-medium italic">
                                                                    Vacío = pagar total (${pendingVal.toFixed(2)})
                                                                </p>
                                                            </div>
                                                            <button
                                                                onClick={() => handlePay(m.id)}
                                                                disabled={isSaving}
                                                                className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase tracking-widest rounded-lg transition-all shadow-md shadow-emerald-600/10 active:scale-95 disabled:opacity-50"
                                                            >
                                                                Confirmar
                                                            </button>
                                                        </div>
                                                    </motion.div>
                                                )}
                                            </AnimatePresence>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </div>

                {/* Footer Info */}
                <div className="p-6 bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-2">
                    <span className="flex h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.5)]"></span>
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">
                        Los ajustes son locales y no alteran los reportes de cobranza oficial.
                    </p>
                </div>
            </motion.div>
        </div>
    );
}
