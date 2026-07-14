"use client";

import { useState } from 'react';
import { CompositionSlice, fmtMoney2 } from '@/lib/memberFinance';
import { PieChart, CheckCircle2 } from 'lucide-react';

// Composición de la deuda pendiente por concepto: barra apilada + lista detallada
// (etiqueta completa, # de cargos y monto por concepto). Nada truncado.
export default function CompositionBar({ slices }: { slices: CompositionSlice[] }) {
    const [hover, setHover] = useState<number | null>(null);
    const total = slices.reduce((s, x) => s + x.amount, 0);

    return (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
            <div className="flex items-start justify-between mb-5 gap-3">
                <div>
                    <h3 className="font-black text-slate-900 text-lg tracking-tight flex items-center gap-2">
                        <PieChart className="w-5 h-5 text-amber-600" /> Lo que debo
                    </h3>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">Desglose por concepto</p>
                </div>
                <div className="text-right shrink-0">
                    <p className="text-2xl font-black text-slate-900 tabular-nums">{fmtMoney2(total)}</p>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total pendiente</p>
                </div>
            </div>

            {slices.length === 0 ? (
                <div className="h-24 flex flex-col items-center justify-center text-emerald-600 gap-1.5">
                    <CheckCircle2 className="w-8 h-8" />
                    <p className="font-black text-sm">¡Estás al día! No tienes deudas pendientes.</p>
                </div>
            ) : (
                <>
                    <div className="flex w-full h-9 rounded-xl overflow-hidden bg-slate-100" style={{ gap: '2px' }}>
                        {slices.map((s, i) => (
                            <div key={s.key}
                                className="h-full transition-opacity first:rounded-l-xl last:rounded-r-xl"
                                style={{ width: `${(s.amount / total) * 100}%`, background: s.color, opacity: hover === null || hover === i ? 1 : 0.35 }}
                                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                                title={`${s.label}: ${fmtMoney2(s.amount)}`} />
                        ))}
                    </div>

                    {/* Lista detallada: etiqueta completa + # cargos + monto + % */}
                    <div className="mt-5 space-y-1">
                        {slices.map((s, i) => (
                            <div key={s.key}
                                className={`flex items-center gap-3 rounded-xl px-3 py-2 transition-colors ${hover === i ? 'bg-slate-50' : ''}`}
                                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                                <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: s.color }} />
                                <span className="text-sm font-bold text-slate-700">{s.label}</span>
                                <span className="text-[11px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-md">{s.count} {s.count === 1 ? 'cargo' : 'cargos'}</span>
                                <span className="text-sm font-black text-slate-900 tabular-nums ml-auto">{fmtMoney2(s.amount)}</span>
                                <span className="text-[11px] font-bold text-slate-400 tabular-nums w-9 text-right">{Math.round((s.amount / total) * 100)}%</span>
                            </div>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}
