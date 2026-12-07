'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, MessageCircle, Search } from 'lucide-react';
import {
    INQUIRY_OUTCOME, MONTH_SHORT, deliveryLabel, durationLabel, ecDate, ecDateTime, filterHistory, historyCsv, historyStats,
    loanProgress, memberName, money, monthlyBars, months, requestTimeline,
    type HistoryRequest, type LoanRequestHistory, type StatusFilter, type StepTone,
} from '@/lib/loanRequestHistory';

const FOREST = '#1E4D2B';
const GOLD = '#C9A24A';
const ROSE = '#C2412D';
const SLATE = '#94A3B8';
const TEAL = '#0F8FA6';

const STATUS_CHIP: Record<HistoryRequest['status'], { label: string; className: string }> = {
    pending: { label: 'Pendiente', className: 'bg-[#F5ECD3] text-[#7A5B12]' },
    approved: { label: 'Aprobada', className: 'bg-[#E3EFE6] text-[#1E4D2B]' },
    rejected: { label: 'Rechazada', className: 'bg-[#F7E3DF] text-[#8A2E1F]' },
    cancelled: { label: 'Cancelada', className: 'bg-slate-100 text-slate-600' },
};

const FILTERS: { id: StatusFilter; label: string }[] = [
    { id: 'all', label: 'Todas' },
    { id: 'pending', label: 'Pendientes' },
    { id: 'approved', label: 'Aprobadas' },
    { id: 'rejected', label: 'Rechazadas' },
    { id: 'cancelled', label: 'Canceladas' },
];

const DOT: Record<StepTone, string> = {
    neutral: 'bg-[#1E4D2B]', good: 'bg-[#2E7D4F]', bad: 'bg-[#C2412D]', muted: 'bg-slate-300', waiting: 'bg-[#C9A24A] animate-pulse',
};

/**
 * Historial de solicitudes de préstamo (Caja → Préstamos → Solicitudes): qué se pidió cada
 * mes y cómo terminó, cifras del ciclo, el recorrido de cada solicitud hasta su préstamo, los
 * pedidos que llegaron por WhatsApp y la descarga en CSV. Trae sus propios datos.
 */
export default function LoanRequestsHistory({ groupId, cycleYear, refreshKey }: { groupId: string; cycleYear: number; refreshKey: string }) {
    const [history, setHistory] = useState<LoanRequestHistory | null>(null);
    const [error, setError] = useState(false);
    const [status, setStatus] = useState<StatusFilter>('all');
    const [query, setQuery] = useState('');
    const [month, setMonth] = useState<string | null>(null);
    const [open, setOpen] = useState<string | null>(null);
    const [showInquiries, setShowInquiries] = useState(false);

    useEffect(() => {
        let cancelled = false;
        fetch(`/api/admin/loan-requests/group/${encodeURIComponent(groupId)}/history?t=${Date.now()}`)
            .then(async (res) => {
                if (!res.ok) throw new Error();
                const data = (await res.json()) as LoanRequestHistory;
                if (cancelled) return;
                setError(false);
                setHistory({ requests: data.requests ?? [], inquiries: data.inquiries ?? [] });
            })
            .catch(() => { if (!cancelled) setError(true); });
        return () => { cancelled = true; };
    }, [groupId, refreshKey]);

    const stats = useMemo(() => (history ? historyStats(history) : null), [history]);
    const bars = useMemo(() => (history ? monthlyBars(history, cycleYear) : []), [history, cycleYear]);
    const visible = useMemo(() => (history ? filterHistory(history.requests, { status, query, month }) : []), [history, status, query, month]);

    if (error) return <p className="rounded-2xl bg-[#F7E3DF] p-4 text-sm font-bold text-[#8A2E1F]">No se pudo cargar el historial. Recarga la página.</p>;
    if (!history || !stats) return <div className="skeleton h-72 rounded-[26px]" aria-label="Cargando historial" />;

    const maxBar = Math.max(1, ...bars.map((bar) => bar.total + bar.whatsapp));
    const download = () => {
        const blob = new Blob([historyCsv(visible)], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `solicitudes-de-prestamo-${cycleYear}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    return (
        <section aria-labelledby="loan-history-title" className="space-y-4">
            {/* Cifras del ciclo + barras por mes */}
            <div className="relative overflow-hidden rounded-[26px] bg-[#1E4D2B] p-5 text-[#F6F5F0] shadow-[0_18px_40px_-24px_rgba(30,77,43,0.8)] sm:p-6">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <p className="text-xs font-bold uppercase tracking-widest text-[#C9A24A]">Historial de solicitudes</p>
                        <h3 id="loan-history-title" className="font-display text-2xl font-extrabold">{stats.total} {stats.total === 1 ? 'solicitud' : 'solicitudes'} en {cycleYear}</h3>
                    </div>
                    <button type="button" onClick={download} disabled={!visible.length}
                        className="press flex min-h-11 items-center gap-2 rounded-xl bg-[#C9A24A] px-4 text-sm font-black text-[#13251A] disabled:opacity-40">
                        <Download className="h-4 w-4" /> Descargar CSV
                    </button>
                </div>

                <dl className="mt-5 flex flex-wrap gap-3 [&>*]:min-w-[140px] [&>*]:flex-1">
                    <Stat label="Aprobadas" value={stats.approvalRate === null ? '—' : `${Math.round(stats.approvalRate * 100)}%`} hint={`${stats.approved} de ${stats.approved + stats.rejected} decididas`} />
                    <Stat label="Prestado desde solicitudes" value={money(stats.approvedAmount)} hint={`de ${money(stats.requestedAmount)} pedidos`} />
                    <Stat label="Respuesta típica" value={durationLabel(stats.medianResponseHours)} hint="desde que el socio pide" />
                    <Stat label="Pidieron por WhatsApp" value={String(stats.whatsappTotal)} hint={`${stats.whatsappReplied} recibieron el enlace`} />
                </dl>

                <div className="mt-6" role="group" aria-label="Solicitudes por mes (toca un mes para filtrar)">
                    <div className="flex h-36 items-end gap-1.5 sm:gap-2">
                        {bars.map((bar) => {
                            const active = month === bar.key;
                            const segment = (count: number, color: string) => count > 0 && (
                                <span className="block w-full" style={{ height: `${(count / maxBar) * 100}%`, background: color }} />
                            );
                            return (
                                <button key={bar.key} type="button" onClick={() => setMonth(active ? null : bar.key)}
                                    aria-pressed={active} aria-label={`${bar.label}: ${bar.total} solicitudes, ${bar.whatsapp} por WhatsApp`}
                                    className={`group flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded-lg pb-0.5 transition ${active ? 'bg-white/15' : 'hover:bg-white/10'}`}>
                                    {bar.total + bar.whatsapp > 0 && <span className="mb-1 text-[11px] font-black text-[#F6F5F0]">{bar.total || ''}</span>}
                                    <span className="flex w-[70%] max-w-7 flex-col-reverse overflow-hidden rounded-t-md" style={{ height: `${((bar.total + bar.whatsapp) / maxBar) * 100}%` }}>
                                        {segment(bar.approved, '#7FC497')}
                                        {segment(bar.rejected, '#E58B78')}
                                        {segment(bar.cancelled, SLATE)}
                                        {segment(bar.pending, GOLD)}
                                        {segment(bar.whatsapp, 'repeating-linear-gradient(135deg,#5EC4D6 0 3px,transparent 3px 6px)')}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    <div className="mt-1 flex gap-1.5 sm:gap-2">
                        {MONTH_SHORT.map((label, index) => (
                            <span key={label} className={`min-w-0 flex-1 text-center text-[11px] font-bold ${month === bars[index]?.key ? 'text-[#C9A24A]' : 'text-[#F6F5F0]/70'}`}>{label}</span>
                        ))}
                    </div>
                    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold text-[#F6F5F0]/80">
                        <Legend color="#7FC497" label="Aprobadas" />
                        <Legend color="#E58B78" label="Rechazadas" />
                        <Legend color={SLATE} label="Canceladas" />
                        <Legend color={GOLD} label="Pendientes" />
                        <Legend color="#5EC4D6" label="Pedidos por WhatsApp" striped />
                    </ul>
                </div>
            </div>

            {/* Filtros */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap gap-1.5">
                    {FILTERS.map((filter) => (
                        <button key={filter.id} type="button" onClick={() => setStatus(filter.id)} aria-pressed={status === filter.id}
                            className={`press min-h-11 rounded-full px-4 text-sm font-bold transition sm:min-h-9 ${status === filter.id ? 'bg-[#1E4D2B] text-[#F6F5F0]' : 'bg-white text-[#4B5A50] ring-1 ring-slate-200 hover:bg-[#EEF4EF]'}`}>
                            {filter.label}
                        </button>
                    ))}
                </div>
                <label className="relative min-w-[200px] flex-1">
                    <span className="sr-only">Buscar socio o motivo</span>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar socio o motivo"
                        className="min-h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-base sm:text-sm" />
                </label>
                {month && (
                    <button type="button" onClick={() => setMonth(null)} className="min-h-11 rounded-full bg-[#F5ECD3] px-4 text-sm font-bold text-[#7A5B12]">
                        {MONTH_SHORT[Number(month.slice(5)) - 1]} ✕
                    </button>
                )}
            </div>

            {/* Lista */}
            {visible.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-slate-200 bg-white py-10 text-center text-sm font-bold text-slate-500">
                    {history.requests.length ? 'Ninguna solicitud coincide con el filtro.' : 'Todavía no hay solicitudes en este grupo.'}
                </p>
            ) : (
                <ul className="space-y-2">
                    {visible.map((r) => {
                        const chip = STATUS_CHIP[r.status];
                        const progress = loanProgress(r);
                        const expanded = open === r.id;
                        const shown = r.status === 'approved' ? Number(r.approved_amount ?? r.amount) : Number(r.amount);
                        return (
                            <li key={r.id} className="overflow-hidden rounded-[20px] bg-white shadow-[0_6px_20px_-14px_rgba(19,37,26,0.35)] ring-1 ring-slate-100">
                                <button type="button" onClick={() => setOpen(expanded ? null : r.id)} aria-expanded={expanded}
                                    className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-[#F6F5F0]">
                                    <div className="min-w-[180px] flex-1">
                                        <p className="font-black capitalize text-[#13251A]">{memberName(r).toLowerCase()}</p>
                                        <p className="text-xs font-semibold text-slate-500">
                                            {ecDate(r.created_at)} · {months(r.status === 'approved' ? r.approved_term_months : r.term_months)}
                                            {r.reason ? ` · «${r.reason}»` : ''}
                                        </p>
                                        {progress.health !== 'none' && (
                                            <div className="mt-2 max-w-sm">
                                                {progress.health !== 'voided' && (
                                                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                                                        <div className="grow-in h-full rounded-full" style={{ width: `${Math.round(progress.ratio * 100)}%`, background: progress.health === 'overdue' ? ROSE : FOREST }} />
                                                    </div>
                                                )}
                                                <p className={`mt-1 text-xs font-bold ${progress.health === 'overdue' || progress.health === 'voided' ? 'text-[#C2412D]' : 'text-[#2E7D4F]'}`}>{progress.label}</p>
                                            </div>
                                        )}
                                    </div>
                                    <p className="font-display text-xl font-extrabold text-[#13251A]">{money(shown)}</p>
                                    <span className={`rounded-full px-3 py-1 text-xs font-black ${chip.className}`}>{chip.label}</span>
                                    <ChevronDown className={`h-5 w-5 text-slate-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                                </button>
                                {expanded && (
                                    <ol className="animate-in fade-in border-t border-slate-100 px-5 py-4">
                                        {requestTimeline(r).map((step, index, all) => (
                                            <li key={step.key} className="relative flex gap-3 pb-4 last:pb-0">
                                                {index < all.length - 1 && <span className="absolute left-[5px] top-4 h-full w-0.5 bg-slate-200" aria-hidden />}
                                                <span className={`relative mt-1.5 h-3 w-3 shrink-0 rounded-full ${DOT[step.tone]}`} aria-hidden />
                                                <div className="min-w-0">
                                                    <p className={`text-sm font-bold ${step.tone === 'muted' ? 'text-slate-500' : 'text-[#13251A]'}`}>{step.title}</p>
                                                    {(step.at || step.detail) && (
                                                        <p className="text-xs text-slate-500">{[step.at ? ecDateTime(step.at) : null, step.detail].filter(Boolean).join(' · ')}</p>
                                                    )}
                                                </div>
                                            </li>
                                        ))}
                                    </ol>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            {/* Pedidos por WhatsApp */}
            {history.inquiries.length > 0 && (
                <div className="rounded-[20px] bg-white ring-1 ring-slate-100">
                    <button type="button" onClick={() => setShowInquiries(!showInquiries)} aria-expanded={showInquiries}
                        className="flex min-h-11 w-full items-center gap-2 px-4 py-3 text-left">
                        <MessageCircle className="h-5 w-5" style={{ color: TEAL }} />
                        <span className="flex-1 text-sm font-black text-[#13251A]">Pedidos que llegaron por WhatsApp ({history.inquiries.length})</span>
                        <ChevronDown className={`h-5 w-5 text-slate-400 transition-transform ${showInquiries ? 'rotate-180' : ''}`} />
                    </button>
                    {showInquiries && (
                        <ul className="divide-y divide-slate-100 border-t border-slate-100">
                            {history.inquiries.map((inquiry) => (
                                <li key={inquiry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                                    <p className="min-w-[160px] flex-1 text-sm font-bold capitalize text-[#13251A]">
                                        {inquiry.user_id ? memberName(inquiry).toLowerCase() : 'Número desconocido'}
                                    </p>
                                    <p className="text-xs text-slate-500">{ecDateTime(inquiry.created_at)}</p>
                                    <p className="w-full text-xs font-semibold text-slate-600 sm:w-auto">
                                        {INQUIRY_OUTCOME[inquiry.outcome]}
                                        {inquiry.delivery_status && inquiry.outcome !== 'repeated' && inquiry.outcome !== 'unknown_sender' ? ` · ${deliveryLabel(inquiry.delivery_status)}` : ''}
                                    </p>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </section>
    );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
    return (
        <div className="rounded-2xl bg-white/10 px-4 py-3">
            <dt className="text-xs font-bold text-[#F6F5F0]/75">{label}</dt>
            <dd className="font-display text-2xl font-extrabold leading-tight">{value}</dd>
            <dd className="text-xs text-[#F6F5F0]/70">{hint}</dd>
        </div>
    );
}

function Legend({ color, label, striped }: { color: string; label: string; striped?: boolean }) {
    return (
        <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: striped ? `repeating-linear-gradient(135deg,${color} 0 2px,transparent 2px 4px)` : color, outline: striped ? `1px solid ${color}` : undefined }} />
            {label}
        </li>
    );
}
