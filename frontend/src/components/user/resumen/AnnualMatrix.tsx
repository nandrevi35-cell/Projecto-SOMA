"use client";

import { MatrixRow, MONTHS_INITIAL, fmtMoney, fmtMoney2, LiveStatus } from '@/lib/memberFinance';
import { CalendarRange, ChevronLeft, ChevronRight } from 'lucide-react';

// Matriz anual concepto × mes (Ene–Dic). Cada celda = estado del concepto ese mes.
// Estado por color reforzado por texto en la leyenda (no solo color).
const STATUS_STYLE: Record<LiveStatus | 'none', { bg: string; text: string; label: string }> = {
    paid: { bg: 'bg-emerald-500', text: 'text-white', label: 'Pagado' },
    partial: { bg: 'bg-amber-400', text: 'text-amber-950', label: 'Parcial' },
    overdue: { bg: 'bg-rose-500', text: 'text-white', label: 'En mora' },
    pending: { bg: 'bg-slate-200', text: 'text-slate-600', label: 'Pendiente' },
    none: { bg: 'bg-transparent', text: 'text-slate-300', label: 'Sin cargo' },
};

interface Props {
    rows: MatrixRow[];
    years: number[];
    year: number;
    onYear: (y: number) => void;
}

export default function AnnualMatrix({ rows, years, year, onYear }: Props) {
    const idx = years.indexOf(year);
    const go = (d: number) => { const ni = idx + d; if (ni >= 0 && ni < years.length) onYear(years[ni]); };

    return (
        <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
                <div>
                    <h3 className="font-black text-slate-900 text-lg tracking-tight flex items-center gap-2">
                        <CalendarRange className="w-5 h-5 text-slate-600" /> Mi año en un vistazo
                    </h3>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">Estado de cada aporte mes a mes</p>
                </div>
                <div className="flex items-center gap-1 bg-slate-50 rounded-xl border border-slate-200 p-1">
                    <button onClick={() => go(1)} disabled={idx >= years.length - 1}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition">
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-black text-slate-900 text-sm w-12 text-center tabular-nums">{year}</span>
                    <button onClick={() => go(-1)} disabled={idx <= 0}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition">
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {rows.length === 0 ? (
                <div className="py-10 text-center text-slate-400 font-bold text-sm">No hay cargos registrados en {year}.</div>
            ) : (
                <div className="space-y-2 md:hidden">
                    {rows.map(row => <details key={row.key} className="rounded-xl border border-slate-200 bg-slate-50/50"><summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-slate-800"><span className="min-w-0 break-words">{row.label}</span><span className="shrink-0 font-mono">{fmtMoney(row.total)}</span></summary><div className="space-y-1 border-t border-slate-200 p-3">{row.cells.map((cell, index) => <div key={index} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-sm"><span className="font-semibold text-slate-600">{MONTHS_INITIAL[index]}</span><span className="text-right font-semibold text-slate-800">{cell.status === 'none' ? 'Sin cargo' : `${fmtMoney2(cell.amount)} · ${STATUS_STYLE[cell.status].label}`}{cell.fine > 0 ? ` · multa ${fmtMoney2(cell.fine)}` : ''}</span></div>)}</div></details>)}
                </div>
            )}
            {rows.length > 0 && (
                <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-separate" style={{ borderSpacing: '2px' }}>
                        <thead>
                            <tr>
                                <th className="text-left text-[10px] font-black uppercase tracking-widest text-slate-400 pr-3 pb-1">Concepto</th>
                                {MONTHS_INITIAL.map((m, i) => (
                                    <th key={i} className="text-center text-[10px] font-black text-slate-400 pb-1 w-7">{m}</th>
                                ))}
                                <th className="text-right text-[10px] font-black uppercase tracking-widest text-slate-400 pl-3 pb-1">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={row.key}>
                                    <td className="pr-3 whitespace-nowrap">
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: row.color }} />
                                            <span className="text-xs font-bold text-slate-700">{row.label}</span>
                                        </span>
                                    </td>
                                    {row.cells.map((cell, i) => {
                                        const st = STATUS_STYLE[cell.status];
                                        const has = cell.status !== 'none';
                                        return (
                                            <td key={i} className="p-0">
                                                <div
                                                    title={has ? `${row.label} · ${st.label}: ${fmtMoney2(cell.amount)}${cell.fine > 0 ? ` (+${fmtMoney2(cell.fine)} multa)` : ''}` : ''}
                                                    className={`h-7 rounded-md flex items-center justify-center text-[10px] font-black ${st.bg} ${st.text} ${has ? 'cursor-default' : 'border border-dashed border-slate-100'}`}
                                                >
                                                    {has ? fmtMoney(cell.amount).replace('$', '') : ''}
                                                </div>
                                            </td>
                                        );
                                    })}
                                    <td className="pl-3 text-right text-xs font-black text-slate-900 tabular-nums whitespace-nowrap">{fmtMoney(row.total)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Leyenda de estados (color + texto) */}
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-4 pt-4 border-t border-slate-100">
                {(['paid', 'partial', 'overdue', 'pending'] as LiveStatus[]).map((s) => (
                    <span key={s} className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
                        <span className={`w-3 h-3 rounded-sm ${STATUS_STYLE[s].bg}`} /> {STATUS_STYLE[s].label}
                    </span>
                ))}
            </div>
        </div>
    );
}
