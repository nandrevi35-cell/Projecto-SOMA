"use client";

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';
import { ITEM_MODAL_LABELS, buildItemModalCharges, fmt } from './suspensionModel';

export function ItemDetailModal({
    type, people, fees, groupConfig, currentTime, isFamilyMode, onClose, onOmit, busy,
}: {
    type: 'fee' | 'agasajo' | 'adminFee';
    people: Member[];
    fees: Fee[];
    groupConfig: any;
    currentTime: Date;
    isFamilyMode: boolean;
    onClose: () => void;
    onOmit: (selections: { memberId: string; chargeIds: string[] }[]) => Promise<void>;
    busy: boolean;
}) {
    const { paid, pending } = useMemo(() => buildItemModalCharges(type, people, fees, groupConfig, currentTime), [type, people, fees, groupConfig, currentTime]);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const toggle = (id: string) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const handleConfirm = async () => {
        const byMember = new Map<string, string[]>();
        for (const row of pending) {
            if (!selected.has(row.id)) continue;
            const arr = byMember.get(row.ownerId) || [];
            arr.push(row.id);
            byMember.set(row.ownerId, arr);
        }
        const selections = Array.from(byMember.entries()).map(([memberId, chargeIds]) => ({ memberId, chargeIds }));
        if (selections.length === 0) return;
        await onOmit(selections);
        setSelected(new Set());
    };

    return (
        <div className="soma-sheet fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                    <h3 className="text-lg font-black text-slate-800">{ITEM_MODAL_LABELS[type]} {isFamilyMode ? '(vinculado)' : ''}</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-5 space-y-6">
                    <div>
                        <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Pendientes — elige cuáles omitir</h4>
                        {pending.some(row => row.fine > 0) && (
                            <p className="text-[11px] font-semibold text-amber-600 mb-2">
                                Las que tienen multa acumulada se marcan aparte -- al omitirlas, esa multa NO desaparece: queda como un cargo de "Multa" pendiente por separado.
                            </p>
                        )}
                        {pending.length === 0 ? (
                            <p className="text-sm text-slate-400">Sin cuotas pendientes.</p>
                        ) : (
                            <div className="space-y-1.5">
                                {pending.map(row => (
                                    <label key={row.id} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                                        <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggle(row.id)} className="w-4 h-4 accent-rose-600" />
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-bold text-slate-700">{row.period} {row.status === 'partial' ? '(parcial)' : ''}</p>
                                            {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{row.ownerName}</p>}
                                            {row.fine > 0 && <p className="text-[11px] font-semibold text-amber-600 mt-0.5">+ {fmt(row.fine)} de multa se conservará aparte</p>}
                                        </div>
                                        <span className="text-sm font-black text-slate-700">{fmt(row.amount - row.paid_amount)}</span>
                                    </label>
                                ))}
                            </div>
                        )}
                    </div>
                    <div>
                        <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Ya pagadas</h4>
                        {paid.length === 0 ? (
                            <p className="text-sm text-slate-400">Sin cuotas pagadas.</p>
                        ) : (
                            <div className="space-y-1.5">
                                {paid.map(row => (
                                    <div key={row.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-100">
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-bold text-slate-700">{row.period}</p>
                                            {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{row.ownerName}</p>}
                                        </div>
                                        <span className="text-sm font-black text-emerald-700">{fmt(row.amount)}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
                <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0">
                    <p className="text-xs font-semibold text-slate-400">{selected.size} seleccionada{selected.size !== 1 ? 's' : ''}</p>
                    <div className="flex items-center gap-2">
                        <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 transition-all">Cerrar</button>
                        <button
                            onClick={handleConfirm}
                            disabled={selected.size === 0 || busy}
                            className="px-4 py-2.5 rounded-xl text-sm font-black bg-rose-600 hover:bg-rose-700 text-white transition-all disabled:opacity-50"
                        >
                            Omitir seleccionadas
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
