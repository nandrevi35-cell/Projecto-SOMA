import React, { useState, useEffect, useMemo } from 'react';
import { XCircle, ArrowRight, Save, Loader2, TrendingUp, Calendar, CheckCircle2, Info } from 'lucide-react';
import { toast } from 'sonner';

interface Loan {
    id: string;
    amount: number;
    original_amount: number;
    term_months: number;
    interest_rate: number;
    created_at: string;
    member_name?: string;
    user_id: string;
}

interface LoanRestructureModalProps {
    isOpen: boolean;
    onClose: () => void;
    loan: Loan;
    paidCharges: any[]; // History of paid installments
    onSuccess: () => void;
}

export function LoanRestructureModal({ isOpen, onClose, loan, paidCharges, onSuccess }: LoanRestructureModalProps) {
    const [newTerm, setNewTerm] = useState<number>(loan.term_months);
    const [loading, setLoading] = useState(false);

    // Initial Setup
    useEffect(() => {
        if (isOpen && loan) {
            setNewTerm(loan.term_months);
        }
    }, [isOpen, loan]);

    // Financial Simulations
    const simulation = useMemo(() => {
        if (!loan) return null;

        // 1. Current Status
        const totalPaidCount = paidCharges.length;
        const originalPrincipalPerMonth = Number(loan.original_amount) / Number(loan.term_months);
        const principalPaid = originalPrincipalPerMonth * totalPaidCount;
        const remainingPrincipal = Number(loan.original_amount) - principalPaid;
        const remainingMonthsOld = Math.max(0, loan.term_months - totalPaidCount);

        // Current Quota (Original)
        const oldInterestPerMonth = Number(loan.original_amount) * (Number(loan.interest_rate) / 100);
        const oldTotalQuota = originalPrincipalPerMonth + oldInterestPerMonth;

        // 2. New Scenario
        const newRemainingMonths = Math.max(1, newTerm - totalPaidCount); // Can't be 0 or neg
        const newPrincipalPerMonth = remainingPrincipal / newRemainingMonths;
        // Flat Rate Fix: Interest based on Original Amount
        const newInterestPerMonth = Number(loan.original_amount) * (Number(loan.interest_rate) / 100);
        const newTotalQuota = newPrincipalPerMonth + newInterestPerMonth;

        // 3. Impact Analysis
        const totalInterestOld = oldInterestPerMonth * remainingMonthsOld;
        const totalInterestNew = newInterestPerMonth * newRemainingMonths;
        const interestDifference = totalInterestOld - totalInterestNew; // Positive = Savings

        return {
            totalPaidCount,
            originalPrincipalPerMonth,
            principalPaid,
            remainingPrincipal,
            remainingMonthsOld,
            oldTotalQuota,
            oldInterestPerMonth,

            newRemainingMonths,
            newPrincipalPerMonth,
            newInterestPerMonth,
            newTotalQuota,

            totalInterestOld,
            totalInterestNew,
            interestDifference,

            // Grand Totals
            totalAmountPaidSoFar: totalPaidCount * oldTotalQuota,
            totalFuturePayable: newRemainingMonths * newTotalQuota,
            grandTotal: (totalPaidCount * oldTotalQuota) + (newRemainingMonths * newTotalQuota),
            totalInterest: ((totalPaidCount * oldTotalQuota) + (newRemainingMonths * newTotalQuota)) - Number(loan.original_amount)
        };
    }, [loan, paidCharges, newTerm]);

    // Projection Table
    const projection = useMemo(() => {
        if (!simulation || !loan) return [];
        const payments = [];
        // Use loan creation date as the start point for accurate sequence
        const baseDate = new Date(loan.created_at);

        for (let i = 1; i <= simulation.newRemainingMonths; i++) {
            const date = new Date(baseDate);
            // The first payment is ALWAYS 1 month after creation
            // So if totalPaidCount is 0, the first one is creation + 1
            // If totalPaidCount is N, the next one is creation + N + 1
            date.setMonth(date.getMonth() + simulation.totalPaidCount + i);

            payments.push({
                num: simulation.totalPaidCount + i,
                date,
                principal: simulation.newPrincipalPerMonth,
                interest: simulation.newInterestPerMonth,
                total: simulation.newTotalQuota
            });
        }
        return payments;
    }, [simulation, loan]);


    const handleRestructure = async () => {
        if (newTerm <= (simulation?.totalPaidCount || 0)) {
            toast.error('El nuevo plazo debe ser mayor a los meses ya pagados.');
            return;
        }
        if (newTerm === loan.term_months) {
            toast.error('El nuevo plazo debe ser diferente al actual.');
            return;
        }

        setLoading(true);
        try {
            const res = await fetch(`/api/admin/loans/${loan.id}/restructure`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ newTermMonths: newTerm })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Error al reestructurar');

            toast.success('Préstamo reestructurado correctamente');
            onSuccess();
            onClose();
        } catch (error: any) {
            console.error(error);
            toast.error(error.message || 'Error desconocido');
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen || !simulation) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm sm:p-4">
            <div className="flex h-[100dvh] w-full max-w-7xl flex-col overflow-hidden bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-300 sm:h-auto sm:max-h-[95vh] sm:rounded-3xl">

                {/* Header System Style */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-4 sm:px-8 sm:py-5">
                    <div className="min-w-0">
                        <h3 className="flex items-center gap-3 text-base font-black tracking-tight text-slate-800 sm:text-xl">
                            <TrendingUp className="w-6 h-6 text-emerald-600" />
                            Reestructuración de Crédito
                        </h3>
                        <p className="text-sm text-slate-500 font-medium mt-1">Ajuste de condiciones y refinanciamiento</p>
                    </div>
                    <button onClick={onClose} aria-label="Cerrar" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 transition-all hover:bg-slate-100 hover:text-slate-600">
                        <XCircle className="w-6 h-6" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-3 sm:p-6">
                    <div className="grid grid-cols-1 gap-4 lg:h-full lg:grid-cols-12 lg:gap-6">

                        {/* LEFT COLUMN: Control Panel */}
                        <div className="lg:col-span-3 flex flex-col gap-4">
                            <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200 flex-1 flex flex-col">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 block">Nuevo Plazo</label>

                                <div className="flex items-center gap-3 mb-6">
                                    <button
                                        onClick={() => setNewTerm(Math.max((simulation.totalPaidCount + 1), newTerm - 1))}
                                        className="w-12 h-12 rounded-xl bg-slate-50 hover:bg-white border border-slate-200 hover:border-slate-300 text-slate-500 hover:text-slate-800 font-black text-xl transition-all flex items-center justify-center shadow-sm"
                                    >
                                        -
                                    </button>
                                    <div className="flex-1 text-center bg-slate-50 rounded-xl py-3 border border-slate-100">
                                        <span className="text-4xl font-black text-slate-800 tracking-tighter block leading-none">{newTerm}</span>
                                        <span className="text-[10px] font-bold text-slate-400 block uppercase pt-1 tracking-wider">Meses</span>
                                    </div>
                                    <button
                                        onClick={() => setNewTerm(newTerm + 1)}
                                        className="w-12 h-12 rounded-xl bg-slate-50 hover:bg-white border border-slate-200 hover:border-slate-300 text-slate-500 hover:text-slate-800 font-black text-xl transition-all flex items-center justify-center shadow-sm"
                                    >
                                        +
                                    </button>
                                </div>

                                <input
                                    type="range"
                                    min={simulation.totalPaidCount + 1}
                                    max={60}
                                    value={newTerm}
                                    onChange={(e) => setNewTerm(Number(e.target.value))}
                                    className="w-full accent-emerald-600 h-2 bg-slate-100 rounded-full appearance-none cursor-pointer mb-3"
                                />
                                <div className="flex justify-between text-[9px] font-bold text-slate-400 uppercase bg-slate-50 px-3 py-1.5 rounded-full border border-slate-100 mb-6">
                                    <span>Min: {simulation.totalPaidCount + 1}m</span>
                                    <span>Max: 60m</span>
                                </div>

                                <div className="mt-auto border-t border-slate-100 pt-4 space-y-3">
                                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Resumen Final</h4>

                                    <div className="flex justify-between items-center group/item">
                                        <span className="text-xs font-bold text-slate-500 group-hover/item:text-slate-700 transition-colors">Capital Original</span>
                                        <span className="text-sm font-black text-slate-800">${Number(loan.original_amount).toFixed(2)}</span>
                                    </div>

                                    <div className="flex justify-between items-center group/item">
                                        <span className="text-xs font-bold text-slate-500 group-hover/item:text-slate-700 transition-colors">Interés Total</span>
                                        <span className="text-sm font-black text-emerald-600">+${simulation.totalInterest.toFixed(2)}</span>
                                    </div>

                                    <div className="flex justify-between items-center pt-3 border-t border-slate-100 mt-2">
                                        <span className="text-xs font-black text-slate-400 uppercase tracking-wide">Total a Pagar</span>
                                        <span className="text-lg font-black text-slate-900">${simulation.grandTotal.toFixed(2)}</span>
                                    </div>
                                    <p className="text-[9px] text-slate-400 text-right font-medium leading-tight mt-1">
                                        (Pagado + Restante)
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* MIDDLE COLUMN: Comparison */}
                        <div className="lg:col-span-4 flex flex-col gap-4">
                            {/* MAIN COMPARISON CARD */}
                            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex-1 flex flex-col">
                                {/* BEFORE (Original Loan) */}
                                <div className="flex-1 border-b border-slate-100 bg-slate-50/50 p-4 sm:p-6">
                                    <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 rounded-lg bg-slate-200 flex items-center justify-center font-black text-slate-600 text-xs">A</div>
                                            <h4 className="font-bold text-slate-600 text-xs uppercase tracking-wide">Condiciones Originales</h4>
                                        </div>
                                        <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest border border-slate-200 px-2 py-0.5 rounded-md bg-white">
                                            Solicitud Inicial
                                        </div>
                                    </div>

                                    <div className="space-y-4 pl-1">
                                        <div>
                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-0.5">Costo Total Original</p>
                                            <div className="flex flex-wrap items-baseline gap-2">
                                                <p className="text-2xl font-black text-slate-400 decoration-slate-300 decoration-2 line-through opacity-70 sm:text-3xl">
                                                    ${(simulation.oldTotalQuota * loan.term_months).toFixed(2)}
                                                </p>
                                                <span className="text-xs font-bold text-slate-400">a {loan.term_months} meses</span>
                                            </div>
                                            <p className="text-[9px] font-bold text-slate-400 mt-1">
                                                Capital Original: ${Number(loan.original_amount).toFixed(2)}
                                            </p>
                                        </div>
                                        <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-200/50">
                                            <div>
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Cuota Original</p>
                                                <p className="text-sm font-bold text-slate-500">${simulation.oldTotalQuota.toFixed(2)}</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Pagado</p>
                                                <p className="text-sm font-bold text-emerald-600/70">{simulation.totalPaidCount} cuotas</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* AFTER (New Structure) */}
                                <div className="relative flex-1 bg-white p-4 sm:p-6">
                                    <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center font-black text-white text-xs shadow-md shadow-emerald-200">B</div>
                                            <h4 className="font-bold text-emerald-900 text-xs uppercase tracking-wide">Nueva Estructura</h4>
                                        </div>
                                        <div className="text-[9px] font-black text-emerald-600 uppercase tracking-widest border border-emerald-100 px-2 py-0.5 rounded-md bg-emerald-50">
                                            Propuesto
                                        </div>
                                    </div>

                                    <div className="space-y-4 pl-1">
                                        <div>
                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-0.5">Saldo a Reestructurar</p>
                                            <div className="flex flex-wrap items-baseline gap-2">
                                                <p className="break-all text-3xl font-black tracking-tighter text-slate-800 sm:text-4xl">${simulation.remainingPrincipal.toFixed(2)}</p>
                                                <span className="text-sm font-bold text-slate-500">a {simulation.newRemainingMonths} meses</span>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-4 bg-slate-50 p-3 rounded-xl border border-slate-100">
                                            <div>
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Nueva Cuota</p>
                                                <div className="flex items-center gap-1">
                                                    <p className="text-base font-black text-emerald-600">${simulation.newTotalQuota.toFixed(2)}</p>
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Interés Fijo</p>
                                                <p className="text-base font-black text-slate-600">${simulation.newInterestPerMonth.toFixed(2)}</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* RIGHT COLUMN: Table */}
                        <div className="flex flex-col lg:col-span-5 lg:h-full">
                            <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:min-h-[400px]">
                                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-100 bg-white px-4 py-4 sm:px-6">
                                    <div className="flex items-center gap-3">
                                        <div className="p-1.5 bg-slate-100 rounded-md">
                                            <Calendar className="w-4 h-4 text-slate-500" />
                                        </div>
                                        <div>
                                            <h4 className="font-black text-slate-800 text-sm">Cronograma</h4>
                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Proyección de Pagos</p>
                                        </div>
                                    </div>
                                    <span className="text-[10px] font-black text-slate-500 bg-slate-100 border border-slate-200 px-3 py-1 rounded-md">
                                        {simulation.newRemainingMonths} Futuras
                                    </span>
                                </div>
                                <div className="relative flex-1 lg:overflow-y-auto scrollbar-thin scrollbar-thumb-slate-200 scrollbar-track-transparent">
                                    <div className="divide-y divide-slate-100 lg:hidden">
                                        {paidCharges.map((charge, idx) => (
                                            <div key={charge.id} className="flex items-center justify-between gap-3 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
                                                <span className="font-semibold">Cuota {idx + 1} · Pagada</span>
                                                <span className="font-mono font-bold line-through">${Number(charge.amount).toFixed(2)}</span>
                                            </div>
                                        ))}
                                        {projection.map((p) => (
                                            <div key={p.num} className="px-4 py-3">
                                                <div className="flex items-center justify-between gap-3">
                                                    <span className="text-sm font-bold text-slate-800">Cuota {p.num} · {p.date.toLocaleDateString('es-ES', { month: 'short', year: 'numeric' })}</span>
                                                    <span className="shrink-0 font-mono text-sm font-black text-slate-900">${p.total.toFixed(2)}</span>
                                                </div>
                                                <p className="mt-1 text-xs text-slate-500">Capital ${p.principal.toFixed(2)} · Interés ${p.interest.toFixed(2)}</p>
                                            </div>
                                        ))}
                                    </div>
                                    <table className="hidden w-full border-collapse text-left lg:table">
                                        <thead className="sticky top-0 bg-slate-50 shadow-sm z-[5]">
                                            <tr className="text-[9px] font-black text-slate-400 uppercase tracking-widest border-y border-slate-100">
                                                <th className="px-5 py-3 first:pl-6 last:pr-6">#</th>
                                                <th className="px-5 py-3">Fecha</th>
                                                <th className="px-5 py-3 text-right">Capital</th>
                                                <th className="px-5 py-3 text-right">Interés</th>
                                                <th className="px-5 py-3 text-right first:pl-6 last:pr-6">Total</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-50 text-[11px]">
                                            {/* Projected Payments Only for clarity in this view, or we can keep history if needed. User asked for "what I asked for vs what I got", table is detail. Keeping logic but styling it cleaner. */}
                                            {/* 1. Historical Payments (Collapsed or minimal) */}
                                            {paidCharges.map((charge, idx) => (
                                                <tr key={charge.id} className="bg-slate-50/50 text-slate-400">
                                                    <td className="px-5 py-3 font-bold first:pl-6">{idx + 1}</td>
                                                    <td className="px-5 py-3 flex items-center gap-2">
                                                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                                                        <span className="font-medium line-through decoration-slate-300">Pagado</span>
                                                    </td>
                                                    <td className="px-5 py-3 text-right line-through decoration-slate-300">${(simulation.originalPrincipalPerMonth).toFixed(2)}</td>
                                                    <td className="px-5 py-3 text-right line-through decoration-slate-300">${(simulation.oldInterestPerMonth).toFixed(2)}</td>
                                                    <td className="px-5 py-3 font-bold text-right last:pr-6 line-through decoration-slate-300">${Number(charge.amount).toFixed(2)}</td>
                                                </tr>
                                            ))}

                                            {/* 2. Projected Payments */}
                                            {projection.map((p) => (
                                                <tr key={p.num} className="hover:bg-slate-50 transition-colors group">
                                                    <td className="px-5 py-3 font-bold text-slate-500 first:pl-6">{p.num}</td>
                                                    <td className="px-5 py-3 font-bold text-slate-700">
                                                        {p.date.toLocaleDateString('es-ES', { month: 'short', year: 'numeric' })}
                                                    </td>
                                                    <td className="px-5 py-3 font-medium text-slate-500 text-right">${p.principal.toFixed(2)}</td>
                                                    <td className="px-5 py-3 font-medium text-slate-500 text-right">${p.interest.toFixed(2)}</td>
                                                    <td className="px-5 py-3 font-black text-slate-900 text-right last:pr-6">${p.total.toFixed(2)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>

                    </div>
                </div>

                {/* Footer System Style */}
                <div className="z-20 flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-5">
                    <div className="hidden items-center gap-3 text-slate-400 sm:flex">
                        <Info className="w-4 h-4" />
                        <p className="text-[10px] font-bold uppercase tracking-wider max-w-lg">
                            * Confirmar reestructuración
                        </p>
                    </div>
                    <div className="flex w-full gap-2 sm:w-auto sm:gap-4">
                        <button
                            onClick={onClose}
                            className="min-h-11 flex-1 rounded-xl border border-transparent px-3 py-3 text-xs font-black tracking-wide text-slate-500 transition-all hover:border-slate-200 hover:bg-slate-50 hover:text-slate-800 sm:flex-none sm:px-6"
                        >
                            CANCELAR
                        </button>
                        <button
                            onClick={handleRestructure}
                            disabled={loading || newTerm === loan.term_months}
                            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-3 text-xs font-black text-white shadow-lg shadow-slate-900/20 transition-all hover:bg-black hover:shadow-xl hover:shadow-slate-900/30 disabled:cursor-not-allowed disabled:shadow-none disabled:opacity-50 sm:flex-none sm:px-8"
                        >
                            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                            CONFIRMAR CAMBIOS
                        </button>
                    </div>
                </div>

            </div>
        </div>
    );
}
