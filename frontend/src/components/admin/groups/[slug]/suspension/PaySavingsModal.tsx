"use client";

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';
import { PAYABLE_SECTION_LABELS, PAYABLE_TYPE_ORDER, buildPayableCharges, fmt, roundCents } from './suspensionModel';
import type { PayableRow } from './suspensionModel';

export function PaySavingsModal({
    people, fees, loans, groupConfig, currentTime, availableFavor, isFamilyMode, onClose, onPay, busy,
}: {
    people: Member[]; fees: Fee[]; loans: any[]; groupConfig: any; currentTime: Date; availableFavor: number;
    isFamilyMode: boolean; onClose: () => void; onPay: (chargeIds: string[]) => Promise<void>; busy: boolean;
}) {
    const rows = useMemo(() => buildPayableCharges(people, fees, loans, groupConfig, currentTime), [people, fees, loans, groupConfig, currentTime]);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const toggle = (id: string) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const sections = useMemo(
        () => PAYABLE_TYPE_ORDER
            .map(type => ({ type, rows: rows.filter(r => r.type === type) }))
            .filter(s => s.rows.length > 0),
        [rows]
    );

    const toggleSection = (sectionRows: PayableRow[]) => {
        const allSelected = sectionRows.every(r => selected.has(r.id));
        setSelected(prev => {
            const next = new Set(prev);
            for (const r of sectionRows) {
                if (allSelected) next.delete(r.id); else next.add(r.id);
            }
            return next;
        });
    };

    const selectedTotal = rows.filter(r => selected.has(r.id)).reduce((acc, r) => acc + r.owed, 0);
    const exceedsAvailable = selectedTotal > availableFavor;

    const rowById = useMemo(() => new Map(rows.map(r => [r.id, r])), [rows]);

    // Simulación en vivo del reparto: el admin elige a mano qué pagar, así que el orden
    // de cobertura es el orden en que fue marcando cada casilla (selected, un Set, ya
    // preserva orden de inserción), no la fecha de vencimiento -- el backend
    // (settleMemberSavings) respeta ese mismo orden cuando recibe chargeIds explícitos.
    const { coverageById, remainingAvailable } = useMemo(() => {
        const map = new Map<string, { covered: number; remaining: number }>();
        let runningAvailable = availableFavor;
        for (const id of selected) {
            const r = rowById.get(id);
            if (!r) continue;
            const covered = roundCents(Math.min(r.owed, Math.max(runningAvailable, 0)));
            const remaining = roundCents(r.owed - covered);
            map.set(id, { covered, remaining });
            runningAvailable = roundCents(runningAvailable - covered);
        }
        return { coverageById: map, remainingAvailable: Math.max(runningAvailable, 0) };
    }, [rowById, selected, availableFavor]);

    const handleConfirm = async () => {
        const chargeIds = Array.from(selected);
        if (chargeIds.length === 0) return;
        await onPay(chargeIds);
        setSelected(new Set());
    };

    return (
        <div className="soma-sheet fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                    <h3 className="text-lg font-black text-slate-800">Pagar con ahorro {isFamilyMode ? '(vinculado)' : ''}</h3>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                    <p className="text-[11px] font-semibold text-slate-400">
                        Se pagan en el orden en que las vayas marcando, hasta agotar el ahorro disponible -- lo que no alcance a cubrir queda pendiente o parcial.
                    </p>
                    {sections.length === 0 ? (
                        <p className="text-sm text-slate-400">Sin deudas pendientes.</p>
                    ) : sections.map(section => {
                        const allSelected = section.rows.every(r => selected.has(r.id));
                        return (
                            <div key={section.type}>
                                <div className="flex items-center justify-between mb-2">
                                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-400">
                                        {PAYABLE_SECTION_LABELS[section.type]}
                                    </h4>
                                    <button
                                        onClick={() => toggleSection(section.rows)}
                                        className="text-[11px] font-bold text-emerald-600 hover:text-emerald-700 transition-colors"
                                    >
                                        {allSelected ? 'Deseleccionar todos' : 'Seleccionar todos'}
                                    </button>
                                </div>
                                <div className="space-y-1.5">
                                    {section.rows.map(row => {
                                        const coverage = coverageById.get(row.id);
                                        const isPartial = coverage && coverage.remaining > 0.005;
                                        return (
                                        <label key={row.id} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors">
                                            <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggle(row.id)} className="w-4 h-4 accent-emerald-600" />
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-bold text-slate-700">{row.displayLabel}</p>
                                                {isFamilyMode && <p className="text-[11px] font-semibold text-slate-400 capitalize">{row.ownerName}</p>}
                                                {row.fine > 0 && <p className="text-[11px] font-semibold text-amber-600 mt-0.5">Incluye {fmt(row.fine)} de multa</p>}
                                                {isPartial && (
                                                    <p className="text-[11px] font-black text-amber-600 mt-0.5">
                                                        Cubre {fmt(coverage!.covered)} · queda debiendo {fmt(coverage!.remaining)}
                                                    </p>
                                                )}
                                            </div>
                                            <span className={`text-sm font-black ${isPartial ? 'text-amber-600' : 'text-slate-700'}`}>{fmt(row.owed)}</span>
                                        </label>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
                <div className="p-4 border-t border-slate-100 shrink-0 space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-slate-400">
                            Ahorro disponible: <span className={`font-black ${exceedsAvailable ? 'text-amber-600' : 'text-slate-700'}`}>{fmt(remainingAvailable)}</span>
                            {selected.size > 0 && <span className="text-slate-300"> (de {fmt(availableFavor)})</span>}
                        </span>
                        <span className={exceedsAvailable ? 'text-amber-600' : 'text-slate-400'}>
                            Seleccionado: <span className="font-black">{fmt(selectedTotal)}</span>
                        </span>
                    </div>
                    {exceedsAvailable && (
                        <p className="text-[11px] font-semibold text-amber-600">
                            El ahorro no alcanza para todo lo seleccionado -- se pagará en orden hasta agotarse, dejando el resto pendiente o parcial.
                        </p>
                    )}
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-slate-400">{selected.size} cargo{selected.size !== 1 ? 's' : ''} seleccionado{selected.size !== 1 ? 's' : ''}</p>
                        <div className="flex items-center gap-2">
                            <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 transition-all">Cerrar</button>
                            <button
                                onClick={handleConfirm}
                                disabled={selected.size === 0 || busy}
                                className="px-4 py-2.5 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-600 text-white transition-all disabled:opacity-50"
                            >
                                Pagar seleccionadas
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
