"use client";

import { EnrichedCharge, CONCEPTS, fmtMoney2, LiveStatus } from '@/lib/memberFinance';
import { CalendarClock, CheckCircle2, AlertCircle, Clock, CircleDashed } from 'lucide-react';

const STATUS_CHIP: Record<LiveStatus, { cls: string; label: string; Icon: any }> = {
    paid: { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: 'Pagado', Icon: CheckCircle2 },
    partial: { cls: 'bg-amber-50 text-amber-700 border-amber-200', label: 'Parcial', Icon: CircleDashed },
    overdue: { cls: 'bg-rose-50 text-rose-700 border-rose-200', label: 'En mora', Icon: AlertCircle },
    pending: { cls: 'bg-slate-50 text-slate-600 border-slate-200', label: 'Pendiente', Icon: Clock },
};

// Próximos vencimientos: todo lo no pagado, ordenado por fecha, mora resaltada.
export default function UpcomingTable({ charges, limit }: { charges: EnrichedCharge[]; limit?: number }) {
    let rows = charges
        .filter((c) => c.liveStatus !== 'paid')
        .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
    if (limit) rows = rows.slice(0, limit);

    return (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-6 py-5 border-b border-slate-100 flex items-center gap-2">
                <CalendarClock className="w-5 h-5 text-slate-600" />
                <h3 className="font-black text-slate-900 text-lg tracking-tight">Próximos vencimientos</h3>
            </div>
            {rows.length === 0 ? (
                <div className="py-10 text-center text-emerald-600 font-black text-sm flex flex-col items-center gap-1.5">
                    <CheckCircle2 className="w-7 h-7" /> No tienes pagos pendientes.
                </div>
            ) : (
                <div className="divide-y divide-slate-50">
                    {rows.map((c) => {
                        const meta = CONCEPTS[c.conceptKey];
                        const chip = STATUS_CHIP[c.liveStatus];
                        return (
                            <div key={c.id} className={`flex flex-wrap items-center gap-3 px-4 py-4 sm:flex-nowrap sm:gap-4 sm:px-6 ${c.liveStatus === 'overdue' ? 'bg-rose-50/40' : ''}`}>
                                <span className="w-2.5 h-9 rounded-full shrink-0" style={{ background: meta.color }} />
                                <div className="min-w-0 flex-1">
                                    <p className="font-bold text-slate-900 text-sm truncate">{meta.label}</p>
                                    <p className="text-xs text-slate-400 font-semibold">
                                        Vence el {new Date(c.due_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                                        {c.liveStatus === 'overdue' && c.daysOverdue > 0 && <span className="text-rose-600"> · {c.daysOverdue} días de mora</span>}
                                    </p>
                                </div>
                                <div className="w-full text-left sm:w-auto sm:shrink-0 sm:text-right">
                                    <p className="font-black text-slate-900 tabular-nums">{fmtMoney2(c.totalPending)}</p>
                                    {c.fine > 0 && <p className="text-[11px] font-black text-rose-600">incluye +{fmtMoney2(c.fine)} multa</p>}
                                    {c.paidNum > 0 && c.liveStatus !== 'paid' && <p className="text-[11px] font-bold text-slate-400">abonado {fmtMoney2(c.paidNum)}</p>}
                                </div>
                                <span className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-black uppercase tracking-wide shrink-0 ${chip.cls}`}>
                                    <chip.Icon className="w-3 h-3" /> {chip.label}
                                </span>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
