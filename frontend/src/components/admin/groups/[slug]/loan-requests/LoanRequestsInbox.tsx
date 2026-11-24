import React, { useState } from 'react';
import { CheckCircle2, XCircle, Inbox, Clock, AlertTriangle } from 'lucide-react';
import { formatMemberName } from '@/lib/memberName';
import { AdminLoanRequest, LoanGroupConfig, LoanRequestStatus, STATUS_TONE_CLASSES, StatusTone, ecShortDate, monthsLabel, wasAdjusted } from '@/lib/loanRequests';
import ApproveLoanRequestModal from './ApproveLoanRequestModal';
import RejectLoanRequestModal from './RejectLoanRequestModal';

interface Props {
    requests: AdminLoanRequest[];
    groupConfig: LoanGroupConfig;
    liquidity: { availableLiquidity: number };
    currentTime: Date;
    cycleYear?: number;
    getAvatarColor: (first: string, last: string) => string;
    onApprove: (request: AdminLoanRequest, form: { amount: number; termMonths: number; note: string }) => Promise<boolean>;
    onReject: (request: AdminLoanRequest, reason: string) => Promise<boolean>;
}

const STATUS: Record<LoanRequestStatus, { label: string; tone: StatusTone }> = {
    pending: { label: 'Pendiente', tone: 'amber' },
    approved: { label: 'Aprobada', tone: 'emerald' },
    rejected: { label: 'Rechazada', tone: 'rose' },
    cancelled: { label: 'Cancelada por el socio', tone: 'slate' },
};

const money = (n: number | null) => `$${(Number(n) || 0).toFixed(2)}`;

// Bandeja de solicitudes de préstamo (Caja → Préstamos → Solicitudes): primero las
// pendientes, con aprobar/rechazar; debajo el historial de las ya resueltas.
export default function LoanRequestsInbox({ requests, groupConfig, liquidity, currentTime, cycleYear, getAvatarColor, onApprove, onReject }: Props) {
    const [approving, setApproving] = useState<AdminLoanRequest | null>(null);
    const [rejecting, setRejecting] = useState<AdminLoanRequest | null>(null);
    const pending = requests.filter((r) => r.status === 'pending');
    const resolved = requests.filter((r) => r.status !== 'pending');

    const avatar = (r: AdminLoanRequest) => (
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-black ${getAvatarColor(r.first_name || '', r.last_name || '')}`}>
            {`${(r.last_name || '?')[0]}${(r.first_name || '?')[0]}`.toUpperCase()}
        </div>
    );

    return (
        <div className="space-y-6">
            <section>
                <h3 className="mb-3 text-xs font-black uppercase tracking-widest text-slate-400">Por revisar ({pending.length})</h3>
                {pending.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-10 text-center">
                        <Inbox className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                        <p className="text-sm font-bold text-slate-500">No hay solicitudes pendientes.</p>
                        <p className="text-xs text-slate-400">Los socios piden préstamos desde su Resumen.</p>
                    </div>
                ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                        {pending.map((r) => {
                            const inactive = r.member_status === 'suspended' || r.member_status === 'settled';
                            return (
                                <article key={r.id} className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
                                    <div className="flex items-start gap-3">
                                        {avatar(r)}
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate font-black capitalize text-slate-800">{formatMemberName(r).toLowerCase()}</p>
                                            <p className="flex items-center gap-1 text-xs font-bold text-slate-400"><Clock className="h-3 w-3" /> {ecShortDate(r.created_at)}</p>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-lg font-black text-slate-900">{money(r.amount)}</p>
                                            <p className="text-xs font-bold text-slate-400">a {monthsLabel(r.term_months)}</p>
                                        </div>
                                    </div>
                                    {r.reason && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">“{r.reason}”</p>}
                                    {inactive && (
                                        <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-rose-600">
                                            <AlertTriangle className="h-3.5 w-3.5" /> El socio está suspendido: no se puede aprobar.
                                        </p>
                                    )}
                                    <div className="mt-4 flex gap-2">
                                        <button onClick={() => setRejecting(r)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 py-2 text-xs font-black text-rose-600 hover:bg-rose-50">
                                            <XCircle className="h-4 w-4" /> Rechazar
                                        </button>
                                        <button onClick={() => setApproving(r)} disabled={inactive} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-black text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">
                                            <CheckCircle2 className="h-4 w-4" /> Revisar y aprobar
                                        </button>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}
            </section>

            {resolved.length > 0 && (
                <section>
                    <h3 className="mb-3 text-xs font-black uppercase tracking-widest text-slate-400">Historial</h3>
                    <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                        {resolved.map((r) => {
                            const s = STATUS[r.status];
                            return (
                                <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-black capitalize text-slate-700">{formatMemberName(r).toLowerCase()}</p>
                                        <p className="text-xs font-medium text-slate-500">
                                            Pidió {money(r.amount)} a {monthsLabel(r.term_months)}
                                            {wasAdjusted(r) ? ` · se aprobó ${money(r.approved_amount)} a ${monthsLabel(Number(r.approved_term_months))}` : ''}
                                            {r.resolved_at ? ` · ${ecShortDate(r.resolved_at)}` : ''}
                                        </p>
                                        {r.resolution_note && <p className="text-xs text-slate-400">{r.status === 'rejected' ? 'Motivo' : 'Nota'}: {r.resolution_note}</p>}
                                        {r.status === 'approved' && !r.loan_id && <p className="text-xs font-bold text-amber-600">El préstamo creado se eliminó después.</p>}
                                    </div>
                                    <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wide ${STATUS_TONE_CLASSES[s.tone]}`}>{s.label}</span>
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}

            {approving && <ApproveLoanRequestModal
                key={approving.id}
                request={approving}
                onClose={() => setApproving(null)}
                groupConfig={groupConfig}
                liquidity={liquidity}
                currentTime={currentTime}
                cycleYear={cycleYear}
                onApprove={onApprove}
            />}
            {rejecting && <RejectLoanRequestModal key={rejecting.id} request={rejecting} onClose={() => setRejecting(null)} onReject={onReject} />}
        </div>
    );
}
