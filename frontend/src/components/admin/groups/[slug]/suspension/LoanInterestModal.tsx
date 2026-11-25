"use client";

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';
import { buildLoanInterestRows, fmt } from './suspensionModel';

export function LoanInterestModal({
    people, fees, loans, currentTime, isFamilyMode, onClose, onOmit, busy, onConsolidateCapital, consolidatingLoanId,
}: {
    people: Member[]; fees: Fee[]; loans: any[]; currentTime: Date; isFamilyMode: boolean;
    onClose: () => void; onOmit: (selections: { loanId: string; chargeIds: string[] }[]) => Promise<void>; busy: boolean;
    onConsolidateCapital: (loanId: string) => Promise<void>; consolidatingLoanId: string | null;
}) {
    const rows = useMemo(() => buildLoanInterestRows(people, fees, loans, currentTime), [people, fees, loans, currentTime]);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    // Un botón de consolidar por préstamo (no por cuota): junta todo el capital
    // futuro pendiente de ese préstamo en una sola cuota tipo agasajo. Se calcula
    // sobre los mismos rows ya armados por buildLoanInterestRows, agrupando por
    // loanId.
    const loanCapitalTotals = useMemo(() => {
        const byLoan = new Map<string, { loanId: string; ownerName: string; totalCapital: number; quotas: number }>();
        for (const row of rows) {
            const entry = byLoan.get(row.loanId) || { loanId: row.loanId, ownerName: row.ownerName, totalCapital: 0, quotas: 0 };
            entry.totalCapital += row.capitalPortion;
            entry.quotas += 1;
            byLoan.set(row.loanId, entry);
        }
        return Array.from(byLoan.values()).filter(e => e.totalCapital > 0 && e.quotas > 1);
    }, [rows]);

    const toggle = (id: string) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const handleConfirm = async () => {
        const byLoan = new Map<string, string[]>();
        for (const row of rows) {
            if (!selected.has(row.chargeId)) continue;
            const arr = byLoan.get(row.loanId) || [];
            arr.push(row.chargeId);
            byLoan.set(row.loanId, arr);
        }
        const selections = Array.from(byLoan.entries()).map(([loanId, chargeIds]) => ({ loanId, chargeIds }));
        if (selections.length === 0) return;
        await onOmit(selections);
        setSelected(new Set());
    };

    return (
        <div className="soma-sheet fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                    <h3 className="text-lg font-black text-slate-800">Interés de Préstamos {isFamilyMode ? '(vinculado)' : ''}</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-5">
                    {loanCapitalTotals.length > 0 && (
                        <div className="mb-4 space-y-1.5">
                            <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Consolidar capital restante en una sola cuota (sin multa, arrastra como el agasajo)</h4>
                            {loanCapitalTotals.map(entry => (
                                <div key={entry.loanId} className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-indigo-100 bg-indigo-50/40">
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-slate-700">Préstamo #{entry.loanId.split('-')[0]} · {entry.quotas} cuotas de capital</p>
                                        {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{entry.ownerName}</p>}
                                        <p className="text-[11px] font-semibold text-slate-400 mt-0.5">Capital pendiente: {fmt(entry.totalCapital)}</p>
                                    </div>
                                    <button
                                        onClick={() => onConsolidateCapital(entry.loanId)}
                                        disabled={consolidatingLoanId === entry.loanId || busy}
                                        className="shrink-0 px-3.5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white transition-all disabled:opacity-50"
                                    >
                                        {consolidatingLoanId === entry.loanId ? 'Consolidando...' : 'Consolidar capital'}
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Elige qué cuotas de interés omitir — el capital se mantiene exigible</h4>
                    {rows.length === 0 ? (
                        <p className="text-sm text-slate-400">Sin cuotas con interés pendiente.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {rows.map(row => (
                                <label key={row.chargeId} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                                    <input type="checkbox" checked={selected.has(row.chargeId)} onChange={() => toggle(row.chargeId)} className="w-4 h-4 accent-amber-600" />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-bold text-slate-700">{row.period} · Préstamo #{row.loanId.split('-')[0]}</p>
                                        {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{row.ownerName}</p>}
                                        <p className="text-[11px] font-semibold text-slate-400 mt-0.5">Capital {fmt(row.capitalPortion)} · Interés {fmt(row.interestPortion)}</p>
                                    </div>
                                </label>
                            ))}
                        </div>
                    )}
                </div>
                <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0">
                    <p className="text-xs font-semibold text-slate-400">{selected.size} seleccionada{selected.size !== 1 ? 's' : ''}</p>
                    <div className="flex items-center gap-2">
                        <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 transition-all">Cerrar</button>
                        <button
                            onClick={handleConfirm}
                            disabled={selected.size === 0 || busy}
                            className="px-4 py-2.5 rounded-xl text-sm font-black bg-amber-500 hover:bg-amber-600 text-white transition-all disabled:opacity-50"
                        >
                            Omitir interés seleccionado
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
