"use client";

import { ConceptStat, fmtMoney2 } from '@/lib/memberFinance';
import { Layers } from 'lucide-react';

// Desglose por concepto: TODO diferenciado en un solo lugar — cuota, agasajo,
// gestión, capital, interés, multa, actividad — cada uno con # de cargos,
// pagado, pendiente y multa. Es la vista de máxima especificidad del Resumen.
export default function ConceptBreakdown({ stats }: { stats: ConceptStat[] }) {
    if (stats.length === 0) return null;

    const tot = stats.reduce(
        (a, s) => ({ paid: a.paid + s.paid, pending: a.pending + s.pending, fine: a.fine + s.fine, count: a.count + s.count }),
        { paid: 0, pending: 0, fine: 0, count: 0 },
    );

    return (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-6 py-5 border-b border-slate-100 flex items-center gap-2">
                <Layers className="w-5 h-5 text-slate-600" />
                <div>
                    <h3 className="font-black text-slate-900 text-lg tracking-tight">Desglose por concepto</h3>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">Cada aporte por separado</p>
                </div>
            </div>

            {/* Tabla (desktop) */}
            <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100">
                            <th className="text-left py-3 px-6">Concepto</th>
                            <th className="text-center py-3 px-3">Cargos</th>
                            <th className="text-right py-3 px-3">Pagado</th>
                            <th className="text-right py-3 px-3">Pendiente</th>
                            <th className="text-right py-3 px-3">Multa</th>
                            <th className="text-right py-3 px-6">Total</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                        {stats.map((s) => (
                            <tr key={s.key} className="hover:bg-slate-50/50">
                                <td className="py-3.5 px-6">
                                    <span className="inline-flex items-center gap-2.5">
                                        <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: s.color }} />
                                        <span className="font-bold text-slate-800">{s.label}</span>
                                    </span>
                                </td>
                                <td className="py-3.5 px-3 text-center tabular-nums text-slate-500 font-semibold">{s.count}</td>
                                <td className="py-3.5 px-3 text-right tabular-nums font-bold text-emerald-700">{s.paid > 0 ? fmtMoney2(s.paid) : '—'}</td>
                                <td className="py-3.5 px-3 text-right tabular-nums font-bold text-amber-700">{s.pending > 0 ? fmtMoney2(s.pending) : '—'}</td>
                                <td className="py-3.5 px-3 text-right tabular-nums font-bold text-rose-600">{s.fine > 0 ? fmtMoney2(s.fine) : '—'}</td>
                                <td className="py-3.5 px-6 text-right tabular-nums font-black text-slate-900">{fmtMoney2(s.total)}</td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr className="border-t-2 border-slate-100 bg-slate-50/50">
                            <td className="py-3.5 px-6 font-black text-slate-900 uppercase text-xs tracking-wider">Total</td>
                            <td className="py-3.5 px-3 text-center tabular-nums font-black text-slate-700">{tot.count}</td>
                            <td className="py-3.5 px-3 text-right tabular-nums font-black text-emerald-700">{fmtMoney2(tot.paid)}</td>
                            <td className="py-3.5 px-3 text-right tabular-nums font-black text-amber-700">{fmtMoney2(tot.pending)}</td>
                            <td className="py-3.5 px-3 text-right tabular-nums font-black text-rose-600">{fmtMoney2(tot.fine)}</td>
                            <td className="py-3.5 px-6 text-right tabular-nums font-black text-slate-900">{fmtMoney2(tot.paid + tot.pending + tot.fine)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>

            {/* Tarjetas (mobile) */}
            <div className="md:hidden divide-y divide-slate-50">
                {stats.map((s) => (
                    <div key={s.key} className="p-5">
                        <div className="flex items-center gap-2.5 mb-3">
                            <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: s.color }} />
                            <span className="font-black text-slate-800">{s.label}</span>
                            <span className="text-[11px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-md ml-auto">{s.count} {s.count === 1 ? 'cargo' : 'cargos'}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                            <Mini label="Pagado" value={s.paid} cls="text-emerald-700 bg-emerald-50" />
                            <Mini label="Pendiente" value={s.pending} cls="text-amber-700 bg-amber-50" />
                            <Mini label="Multa" value={s.fine} cls="text-rose-600 bg-rose-50" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

function Mini({ label, value, cls }: { label: string; value: number; cls: string }) {
    return (
        <div className={`rounded-xl py-2 ${cls}`}>
            <p className="text-[9px] font-black uppercase tracking-widest opacity-70">{label}</p>
            <p className="text-sm font-black tabular-nums">{value > 0 ? fmtMoney2(value) : '—'}</p>
        </div>
    );
}
