import React, { useState, useEffect, useMemo } from 'react';
import { X, Plus, Trash2, ArrowUpCircle, ArrowDownCircle, Info, Calculator, LayoutList, Users } from 'lucide-react';
import { motion, AnimatePresence } from '@/components/ui/motion';
import { toast } from 'sonner';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import SomaSelect from '@/components/ui/SomaSelect';
import PayPersonPanel from './liquidity/PayPersonPanel';

interface Movement {
    id: string;
    type: 'in' | 'out';
    amount: string;
    paid_amount: string;
    description: string;
    date: string;
    period: string;
    created_at?: string | null;
    /** Abonos hechos con el ahorro de cuota de un socio (docs/pago-de-egreso-con-ahorro.md). */
    savings_payments?: { id: string; amount: string | number; paid_at: string; user_id: string; full_name: string }[];
}

interface MovementGroup {
    key: string;           // normalized (uppercase) description for grouping
    label: string;         // original description from first item (for display)
    items: Movement[];     // all movements in this group, newest first
    totalAmount: number;
    totalPaid: number;
    totalPending: number;
    latestDate: string;    // used to sort groups
}

interface LiquidityDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    groupId: string;
    period: string; // YYYY-MM
    officialCapital: number;
    monthLabel: string;
    onRefresh?: () => void;
}

// ─── helpers ────────────────────────────────────────────────────────────────

function groupByDescription(movements: Movement[]): MovementGroup[] {
    const map = new Map<string, MovementGroup>();

    for (const m of movements) {
        const key = m.description.trim().toUpperCase();
        if (!map.has(key)) {
            map.set(key, {
                key,
                label: m.description.trim(),
                items: [],
                totalAmount: 0,
                totalPaid: 0,
                totalPending: 0,
                latestDate: m.date,
            });
        }
        const group = map.get(key)!;
        group.items.push(m);
        group.totalAmount += Number(m.amount);
        group.totalPaid += Number(m.paid_amount);
        group.totalPending += Number(m.amount) - Number(m.paid_amount);
        if (new Date(m.date) > new Date(group.latestDate)) {
            group.latestDate = m.date;
        }
    }

    // Sort items within each group newest first
    for (const group of map.values()) {
        group.items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }

    // Sort groups by most recent movement first
    return Array.from(map.values()).sort(
        (a, b) => new Date(b.latestDate).getTime() - new Date(a.latestDate).getTime()
    );
}

const fmt = (n: number) =>
    '$' + Math.abs(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString('es-ES', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });

// ─── component ──────────────────────────────────────────────────────────────

export default function LiquidityDetailModal({
    isOpen,
    onClose,
    groupId,
    period,
    officialCapital,
    monthLabel,
    onRefresh
}: LiquidityDetailModalProps) {
    const [movements, setMovements] = useState<Movement[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [description, setDescription] = useState('');
    const [amount, setAmount] = useState('');
    const [type, setType] = useState<'in' | 'out'>('out');
    const [payingId, setPayingId] = useState<string | null>(null);
    const [payValue, setPayValue] = useState('');
    // Persona (grupo de egresos) que se está pagando sobre su total.
    const [payingGroupKey, setPayingGroupKey] = useState<string | null>(null);
    const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped');
    const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

    useEffect(() => {
        if (isOpen && groupId) {
            fetchMovements();
        }
    }, [isOpen, groupId]);

    const fetchMovements = async () => {
        setIsLoading(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/liquidity/movements`);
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
            onRefresh?.();
        } catch (err) {
            console.error(err);
            toast.error('Error al guardar el movimiento');
        } finally {
            setIsSaving(false);
        }
    };

    const confirmDelete = async () => {
        if (!deleteTargetId) return;
        try {
            const res = await fetch(`/api/admin/groups/liquidity/movements/${deleteTargetId}`, {
                method: 'DELETE'
            });
            if (!res.ok) throw new Error('Failed');
            toast.success('Movimiento eliminado');
            setDeleteTargetId(null);
            fetchMovements();
            onRefresh?.();
        } catch (err) {
            console.error(err);
            toast.error('Error al eliminar');
        }
    };

    const undoSavingsPayment = async (paymentId: string) => {
        setIsSaving(true);
        try {
            const res = await fetch(`/api/admin/groups/liquidity/savings-payments/${paymentId}`, { method: 'DELETE' });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) {
                const message = body && typeof body === 'object' && 'message' in body ? String((body as { message: unknown }).message) : 'No se pudo deshacer';
                throw new Error(message);
            }
            toast.success('Abono con ahorro deshecho: el ahorro vuelve al socio');
            fetchMovements();
            onRefresh?.();
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo deshacer');
        } finally {
            setIsSaving(false);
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
            onRefresh?.();
        } catch (err) {
            console.error(err);
            toast.error('Error al registrar el pago');
        } finally {
            setIsSaving(false);
        }
    };

    const totalPending = movements
        .filter(m => m.type === 'out')
        .reduce((acc, m) => acc + (Number(m.amount) - Number(m.paid_amount)), 0);

    const groups = useMemo(() => groupByDescription(movements), [movements]);

    if (!isOpen) return null;

    // ─── shared movement row renderer ───────────────────────────────────────
    const renderMovementRow = (m: Movement, compact = false) => {
        const amountVal = Number(m.amount);
        const paidVal = Number(m.paid_amount);
        const isCompleted = paidVal >= amountVal;
        const pendingVal = amountVal - paidVal;

        return (
            <div key={m.id} className="group flex flex-col gap-2 p-4 bg-white border border-slate-100 rounded-2xl hover:border-slate-200 hover:shadow-md transition-all">
                <div className="flex items-center gap-4">
                    {!compact && (
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${m.type === 'in' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                            {m.type === 'in' ? <ArrowUpCircle className="w-5 h-5" /> : <ArrowDownCircle className="w-5 h-5" />}
                        </div>
                    )}
                    <div className="flex-1 min-w-0">
                        {!compact && (
                            <div className="flex items-center gap-2">
                                <p className="font-bold text-slate-800 truncate">{m.description}</p>
                                {m.type === 'out' && (
                                    <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${isCompleted ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                        {isCompleted ? 'Pagado' : 'Pendiente'}
                                    </span>
                                )}
                            </div>
                        )}
                        {compact && m.type === 'out' && (
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full inline-block mb-1 ${isCompleted ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                {isCompleted ? 'Pagado' : 'Pendiente'}
                            </span>
                        )}
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                            {fmtDate(m.date)}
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
                            onClick={() => setDeleteTargetId(m.id)}
                            className="p-2.5 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-all opacity-0 group-hover:opacity-100"
                        >
                            <Trash2 className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {(m.savings_payments ?? []).length > 0 && (
                    <ul className="space-y-1.5" aria-label="Pagado con ahorro">
                        {(m.savings_payments ?? []).map((p) => (
                            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                                <span>
                                    <b>${Number(p.amount).toFixed(2)}</b> pagados con el ahorro de <b className="capitalize">{p.full_name.toLocaleLowerCase('es')}</b>
                                    <span className="text-emerald-700"> · se descuenta de su cierre</span>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => undoSavingsPayment(p.id)}
                                    disabled={isSaving}
                                    className="min-h-11 rounded-lg px-3 font-bold text-emerald-800 hover:bg-white disabled:opacity-50 sm:min-h-0 sm:py-1"
                                >
                                    Deshacer
                                </button>
                            </li>
                        ))}
                    </ul>
                )}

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
    };

    // ─── grouped view renderer ───────────────────────────────────────────────
    const renderGroupedView = () => (
        <div className="space-y-4">
            {groups.map((group) => {
                const hasPending = group.totalPending > 0;
                const hasIncome = group.items.some(i => i.type === 'in');

                return (
                    <div key={group.key} className="rounded-3xl border border-slate-100 overflow-hidden shadow-sm">
                        {/* Group Header */}
                        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-50 border-b border-slate-100">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center">
                                    <span className="text-xs font-black text-slate-600">
                                        {group.label.charAt(0).toUpperCase()}
                                    </span>
                                </div>
                                <div>
                                    <p className="font-black text-slate-800 text-sm uppercase tracking-wide">
                                        {group.label}
                                    </p>
                                    <p className="text-[10px] text-slate-400 font-bold">
                                        {group.items.length} movimiento{group.items.length !== 1 ? 's' : ''}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-3">
                            <div className="text-right">
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-0.5">Total pendiente</p>
                                <p className={`text-lg font-black tracking-tight ${hasPending ? 'text-rose-600' : hasIncome ? 'text-emerald-600' : 'text-slate-400'}`}>
                                    {hasPending ? `-${fmt(group.totalPending)}` : fmt(group.totalAmount)}
                                </p>
                                {group.totalPaid > 0 && group.totalPending > 0 && (
                                    <p className="text-[10px] text-slate-400 font-bold">
                                        Pagado: {fmt(group.totalPaid)}
                                    </p>
                                )}
                            </div>
                            {hasPending && (
                                <button
                                    type="button"
                                    onClick={() => setPayingGroupKey(payingGroupKey === group.key ? null : group.key)}
                                    aria-expanded={payingGroupKey === group.key}
                                    className={`min-h-11 rounded-xl px-4 text-xs font-black uppercase tracking-widest transition-all ${payingGroupKey === group.key ? 'bg-slate-800 text-white' : 'bg-emerald-600 text-white shadow-md shadow-emerald-600/15 hover:bg-emerald-700'}`}
                                >
                                    Pagar
                                </button>
                            )}
                            </div>
                        </div>

                        {payingGroupKey === group.key && (
                            <PayPersonPanel
                                groupId={groupId}
                                label={group.label}
                                items={group.items}
                                onCancel={() => setPayingGroupKey(null)}
                                onPaid={() => {
                                    setPayingGroupKey(null);
                                    fetchMovements();
                                    onRefresh?.();
                                }}
                            />
                        )}

                        {/* Group Items */}
                        <div className="p-3 space-y-2 bg-white">
                            {group.items.map((m) => renderMovementRow(m, true))}
                        </div>
                    </div>
                );
            })}
        </div>
    );

    // ─── flat view renderer ──────────────────────────────────────────────────
    const renderFlatView = () => (
        <div className="space-y-2">
            {movements.map((m) => renderMovementRow(m, false))}
        </div>
    );

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-0 backdrop-blur-sm sm:p-4" onClick={onClose}>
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
                className="flex h-dvh w-full max-w-4xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-[2.5rem]"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white p-4 sm:p-8">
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

                <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-4 sm:space-y-8 sm:p-8">
                    {/* Official Balance Section */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-slate-900 rounded-3xl p-6 text-white relative overflow-hidden shadow-xl">
                            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 blur-3xl rounded-full" />
                            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400 mb-1">Capital Oficial</p>
                            <p className="text-3xl font-black tracking-tighter">{fmt(officialCapital)}</p>
                            <p className="text-[10px] text-slate-400 mt-2 flex items-center gap-1.5">
                                <Info className="w-3 h-3" /> Basado en aportes, préstamos y movimientos del mes
                            </p>
                        </div>
                        <div className="bg-white border-2 border-slate-100 rounded-3xl p-6 relative overflow-hidden flex flex-col justify-center">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Pendiente en Egresos (Todos los Meses)</p>
                            <p className={`text-3xl font-black tracking-tighter ${totalPending > 0 ? 'text-rose-600' : 'text-slate-800'}`}>
                                {fmt(totalPending)}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-2 flex items-center gap-1.5">
                                <Info className="w-3 h-3" /> Lo que aún falta por pagar, sin importar el mes
                            </p>
                        </div>
                    </div>

                    {/* Form Section */}
                    <div className="bg-slate-200 rounded-[2rem] p-6 border border-slate-200">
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
                                <SomaSelect label="Tipo de movimiento" value={type} onChange={value => setType(value as 'in' | 'out')} options={[{ value: 'out', label: 'Egreso' }, { value: 'in', label: 'Ingreso' }]} />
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
                        {/* Section header with view toggle */}
                        <div className="flex justify-between items-center px-2">
                            <h4 className="text-xs font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                                <span>Todos los Movimientos</span>
                                {viewMode === 'grouped' && movements.length > 0 && (
                                    <span className="text-[10px] font-bold text-slate-300 normal-case tracking-normal">
                                        — {groups.length} persona{groups.length !== 1 ? 's' : ''}
                                    </span>
                                )}
                            </h4>
                            <div className="flex items-center gap-2">
                                <span className="text-[10px] font-bold lowercase italic text-slate-400">
                                    * Cada uno ya impacta el Capital Oficial de su propio mes
                                </span>
                                {/* View toggle */}
                                {movements.length > 0 && (
                                    <div className="flex items-center bg-slate-100 rounded-xl p-1 gap-1 ml-2 shrink-0">
                                        <button
                                            onClick={() => setViewMode('grouped')}
                                            title="Vista agrupada"
                                            className={`p-1.5 rounded-lg transition-all ${viewMode === 'grouped' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-400 hover:text-slate-600'}`}
                                        >
                                            <Users className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                            onClick={() => setViewMode('flat')}
                                            title="Vista plana"
                                            className={`p-1.5 rounded-lg transition-all ${viewMode === 'flat' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-400 hover:text-slate-600'}`}
                                        >
                                            <LayoutList className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>

                        {isLoading ? (
                            <div className="py-12 flex flex-col items-center gap-3 opacity-30">
                                <div className="w-8 h-8 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                                <p className="text-sm font-bold">Cargando movimientos...</p>
                            </div>
                        ) : movements.length === 0 ? (
                            <div className="py-12 bg-slate-50/50 rounded-3xl border-2 border-dashed border-slate-100 flex flex-col items-center gap-3">
                                <Info className="w-8 h-8 text-slate-300" />
                                <p className="text-sm font-bold text-slate-400">No hay movimientos registrados.</p>
                            </div>
                        ) : (
                            <AnimatePresence mode="wait">
                                <motion.div
                                    key={viewMode}
                                    initial={{ opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -6 }}
                                    transition={{ duration: 0.18 }}
                                >
                                    {viewMode === 'grouped' ? renderGroupedView() : renderFlatView()}
                                </motion.div>
                            </AnimatePresence>
                        )}
                    </div>
                </div>

                {/* Footer Info */}
                <div className="p-6 bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-2">
                    <span className="flex h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.5)]"></span>
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">
                        Un egreso resta su monto completo al registrarse; al pagarse, se recupera en el mes del pago.
                    </p>
                </div>
            </motion.div>
            <ConfirmationModal isOpen={Boolean(deleteTargetId)} onClose={() => setDeleteTargetId(null)} onConfirm={confirmDelete} type="danger" title="Eliminar movimiento" message="El movimiento se eliminará del cálculo de liquidez del grupo." confirmText="Eliminar movimiento" />
        </div>
    );
}
