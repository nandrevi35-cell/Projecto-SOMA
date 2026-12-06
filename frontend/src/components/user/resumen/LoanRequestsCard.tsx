"use client";

import { useState } from 'react';
import { toast } from 'sonner';
import { HandCoins, Plus, Clock } from 'lucide-react';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { fmtMoney2 } from '@/lib/memberFinance';
import { MemberLoanRequests, STATUS_TONE_CLASSES, ecShortDate, memberStatusView, monthsLabel } from '@/lib/loanRequests';
import LoanRequestForm from './LoanRequestForm';

interface Props {
    data: MemberLoanRequests;
    currentTime: Date;
    onCreate: (form: { amount: number; termMonths: number; reason: string }) => Promise<void>;
    onCancel: (id: string) => Promise<void>;
}

// "Solicitar préstamo" del Resumen: botón para pedir, la solicitud en revisión (con
// cancelar) y las últimas respuestas. Los números del préstamo aprobado no se repiten aquí:
// viven en su tarjeta de "Mi préstamo".
export default function LoanRequestsCard({ data, currentTime, onCreate, onCancel }: Props) {
    const [formOpen, setFormOpen] = useState(false);
    const [cancelId, setCancelId] = useState<string | null>(null);
    const { eligibility } = data;
    const recent = data.requests.slice(0, 4);

    const create = async (form: { amount: number; termMonths: number; reason: string }) => {
        await onCreate(form);
        toast.success('Solicitud enviada. Te avisaremos por WhatsApp.');
    };

    const confirmCancel = async () => {
        if (!cancelId) return;
        try {
            await onCancel(cancelId);
            toast.success('Solicitud cancelada');
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo cancelar la solicitud.');
        } finally {
            setCancelId(null);
        }
    };

    return (
        <section className="overflow-hidden rounded-[26px] bg-white shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)]" aria-labelledby="loan-requests-title">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEDE6] px-5 py-4 sm:px-6">
                <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#E7EFE6] text-[#1E4D2B]"><HandCoins className="h-5 w-5" /></div>
                    <div>
                        <h2 id="loan-requests-title" className="font-display text-lg font-extrabold leading-none tracking-tight text-[#13251A]">Solicitar préstamo</h2>
                        <p className="mt-1 text-xs font-bold text-[#6B776F]">
                            {eligibility.canRequest ? `Hasta ${monthsLabel(eligibility.maxTerm)} · ${eligibility.interestRate}% mensual` : 'Pide un préstamo al grupo desde aquí'}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => setFormOpen(true)}
                    disabled={!eligibility.canRequest}
                    className="flex min-h-11 items-center gap-2 rounded-xl bg-[#1E4D2B] px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#10301B] disabled:cursor-not-allowed disabled:opacity-40"
                >
                    <Plus className="h-4 w-4" /> Nueva solicitud
                </button>
            </div>

            <div className="space-y-3 px-5 py-4 sm:px-6">
                {!eligibility.canRequest && eligibility.reason && !data.requests.some((r) => r.status === 'pending') && (
                    <p className="rounded-2xl border border-[#E4E1D6] bg-[#F6F5F0] px-4 py-3 text-sm font-medium text-[#4B5A50]">{eligibility.reason}</p>
                )}

                {recent.length === 0 ? (
                    eligibility.canRequest && <p className="text-sm font-medium text-[#4B5A50]">Todavía no has pedido préstamos en este grupo.</p>
                ) : (
                    <ul className="divide-y divide-[#EFEDE6]">
                        {recent.map((r) => {
                            const view = memberStatusView(r);
                            return (
                                <li key={r.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                                    <div className="min-w-0 flex-1">
                                        <p className="font-extrabold text-[#13251A]">
                                            {fmtMoney2(r.amount)} <span className="font-bold text-[#6B776F]">a {monthsLabel(r.term_months)}</span>
                                        </p>
                                        <p className="mt-0.5 flex items-center gap-1 text-xs font-bold text-[#6B776F]">
                                            <Clock className="h-3 w-3" /> Pedida el {ecShortDate(r.created_at)}
                                            {r.resolved_at && r.status !== 'pending' ? ` · ${r.status === 'cancelled' ? 'cancelada' : 'respondida'} el ${ecShortDate(r.resolved_at)}` : ''}
                                        </p>
                                        {r.reason && <p className="mt-1 text-xs font-medium text-[#4B5A50]">Para: {r.reason}</p>}
                                        {view.detail && <p className="mt-1 text-sm font-medium text-[#4B5A50]">{view.detail}</p>}
                                    </div>
                                    <div className="order-first flex items-center gap-2 sm:order-none">
                                        <span className={`rounded-full border px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide ${STATUS_TONE_CLASSES[view.tone]}`}>{view.label}</span>
                                        {r.status === 'pending' && (
                                            <button type="button" onClick={() => setCancelId(r.id)} className="min-h-11 rounded-lg px-3 text-sm font-extrabold text-[#C2412D] hover:bg-[#FBF1EE]">
                                                Cancelar
                                            </button>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {formOpen && <LoanRequestForm onClose={() => setFormOpen(false)} eligibility={eligibility} currentTime={currentTime} onSubmit={create} />}
            <ConfirmationModal
                isOpen={!!cancelId}
                onClose={() => setCancelId(null)}
                onConfirm={confirmCancel}
                title="¿Cancelar la solicitud?"
                message="Dejará de estar pendiente de revisión. Podrás enviar otra cuando quieras."
                type="danger"
                confirmText="Sí, cancelar"
            />
        </section>
    );
}
