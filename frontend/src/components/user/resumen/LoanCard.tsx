"use client";

import { LoanView, fmtMoney2, CONCEPTS, LiveStatus } from '@/lib/memberFinance';
import { Banknote, TrendingDown, Percent, CalendarDays } from 'lucide-react';

const STATUS_TXT: Record<LiveStatus, { cls: string; label: string }> = {
    paid: { cls: 'text-emerald-700 bg-emerald-50 border-emerald-200', label: 'Pagada' },
    partial: { cls: 'text-amber-700 bg-amber-50 border-amber-200', label: 'Parcial' },
    overdue: { cls: 'text-rose-700 bg-rose-50 border-rose-200', label: 'En mora' },
    pending: { cls: 'text-slate-600 bg-slate-50 border-slate-200', label: 'Pendiente' },
};

// Tarjeta de préstamo: progreso de capital + términos + tabla de amortización.
// `compact` (Resumen) omite la tabla de cuotas.
export default function LoanCard({ loan, compact = false }: { loan: LoanView; compact?: boolean }) {
    const capColor = CONCEPTS.capital.color;
    const intColor = CONCEPTS.interest.color;

    return (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2">
                    <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center"><Banknote className="w-5 h-5" /></div>
                    <div>
                        <h3 className="font-black text-slate-900 text-lg tracking-tight leading-none">Préstamo</h3>
                        <p className="text-xs text-slate-400 font-bold mt-0.5">{loan.notes || 'Sin descripción'}</p>
                    </div>
                </div>
                <span className={`px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wide border ${loan.remaining <= 0 ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-blue-700 bg-blue-50 border-blue-200'}`}>
                    {loan.remaining <= 0 ? 'Liquidado' : 'Activo'}
                </span>
            </div>

            <div className="p-6 space-y-5">
                {/* Términos */}
                <div className="grid grid-cols-3 gap-3">
                    <Term icon={Banknote} label="Monto" value={fmtMoney2(loan.original)} />
                    <Term icon={Percent} label="Interés" value={`${loan.rate}%`} />
                    <Term icon={CalendarDays} label="Plazo" value={`${loan.term} m`} />
                </div>

                {/* Progreso de capital */}
                <div>
                    <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-black uppercase tracking-widest text-slate-400">Capital pagado</span>
                        <span className="text-sm font-black text-slate-900 tabular-nums">{loan.progress}%</span>
                    </div>
                    <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full transition-all" style={{ width: `${loan.progress}%`, background: capColor }} />
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-xs font-bold">
                        <span className="text-slate-500">{fmtMoney2(loan.capitalPaid)} de {fmtMoney2(loan.capitalTotal)}</span>
                        <span className="text-rose-600 flex items-center gap-1"><TrendingDown className="w-3 h-3" /> Falta {fmtMoney2(loan.remaining)}</span>
                    </div>
                </div>

                {/* Celular: una fila por cuota, sin desplazamiento lateral. */}
                {!compact && loan.installments.length > 0 && (
                    <ul className="divide-y divide-slate-100 sm:hidden" aria-label="Cuotas del préstamo">
                        {loan.installments.map((inst) => {
                            const chip = STATUS_TXT[inst.status];
                            return (
                                <li key={inst.period} className="flex items-center justify-between gap-3 py-2.5">
                                    <div className="min-w-0">
                                        <p className="font-bold text-slate-800">{inst.label}</p>
                                        <p className="text-xs tabular-nums text-slate-500">
                                            <span style={{ color: capColor }}>Capital</span> {fmtMoney2(inst.capitalAmt)}
                                            {inst.interestAmt > 0 && <> · <span style={{ color: intColor }}>Interés</span> {fmtMoney2(inst.interestAmt)}</>}
                                        </p>
                                    </div>
                                    <div className="shrink-0 text-right">
                                        <p className="font-black tabular-nums text-slate-900">{fmtMoney2(inst.totalAmt)}</p>
                                        <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-black border ${chip.cls}`}>{chip.label}</span>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                {!compact && loan.installments.length > 0 && (
                    <div className="hidden overflow-x-auto -mx-2 sm:block">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100">
                                    <th className="text-left py-2 px-2">Mes</th>
                                    <th className="text-right py-2 px-2"><span style={{ color: capColor }}>Capital</span></th>
                                    <th className="text-right py-2 px-2"><span style={{ color: intColor }}>Interés</span></th>
                                    <th className="text-right py-2 px-2">Cuota</th>
                                    <th className="text-right py-2 px-2">Estado</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {loan.installments.map((inst) => {
                                    const chip = STATUS_TXT[inst.status];
                                    return (
                                        <tr key={inst.period} className="hover:bg-slate-50/50">
                                            <td className="py-2.5 px-2 font-bold text-slate-700">{inst.label}</td>
                                            <td className="py-2.5 px-2 text-right tabular-nums text-slate-700">{fmtMoney2(inst.capitalAmt)}</td>
                                            <td className="py-2.5 px-2 text-right tabular-nums text-slate-700">{inst.interestAmt > 0 ? fmtMoney2(inst.interestAmt) : '—'}</td>
                                            <td className="py-2.5 px-2 text-right tabular-nums font-black text-slate-900">{fmtMoney2(inst.totalAmt)}</td>
                                            <td className="py-2.5 px-2 text-right">
                                                <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black border ${chip.cls}`}>{chip.label}</span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}

function Term({ icon: Icon, label, value }: { icon: any; label: string; value: string }) {
    return (
        <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100">
            <div className="flex items-center gap-1 text-slate-400 mb-1"><Icon className="w-3.5 h-3.5" /><span className="text-[10px] font-black uppercase tracking-widest">{label}</span></div>
            <p className="text-base font-black text-slate-900 tabular-nums">{value}</p>
        </div>
    );
}
