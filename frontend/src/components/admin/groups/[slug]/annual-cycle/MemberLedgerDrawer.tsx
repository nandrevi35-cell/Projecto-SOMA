"use client";

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown, HandCoins, MessageCircle, ShieldAlert, X } from 'lucide-react';
import type { MemberLedger } from '@/lib/annualCycle';
import { methodLabel, type Payout } from '../annual-closeout/closeoutShared';
import { GROUP_COLORS, PART_COLORS, StackedBar, memberParts, money } from './cycleUi';
import { CapitalReceipt } from './CapitalReceipt';

/** El recibo de un socio: de dónde sale cada dólar que recibe y qué falta hacer con él. */
export function MemberLedgerDrawer({ member, payouts, frozen, onClose, onPrepare, onPreviewDraft, onOpenSuspensionDetails, thresholdPercent = 65 }: {
    member: MemberLedger;
    thresholdPercent?: number;
    payouts: Payout[];
    frozen: boolean;
    onClose: () => void;
    onPrepare: (member: MemberLedger) => void;
    onPreviewDraft: (member: MemberLedger) => void;
    onOpenSuspensionDetails?: (memberId: string) => void;
}) {
    const [storyOpen, setStoryOpen] = useState(true);
    const closeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        closeRef.current?.focus();
        const onKey = (event: KeyboardEvent) => {
            // Si hay un diálogo encima (entrega, mensaje), Escape es suyo.
            if (document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 2) return;
            if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    const name = member.fullName.toLocaleLowerCase('es');
    const own = payouts.filter(p => p.userId === member.userId);
    const agasajoExcluded = member.agasajoRefund <= 0.004 && member.agasajoEligible > 0.004;

    return (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/40" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
            <aside role="dialog" aria-modal="true" aria-labelledby="ledger-title" className="animate-in slide-in-from-right-full duration-300 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
                <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
                    <div className="min-w-0">
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Recibo del ciclo</p>
                        <h3 id="ledger-title" className="mt-1 truncate text-xl font-bold capitalize text-slate-950">{name}</h3>
                        <p className="mt-0.5 text-xs text-slate-500">{member.status === 'suspended' ? 'Socio suspendido' : 'Socio activo'}{frozen ? ' · montos aprobados' : ' · vista previa'}</p>
                    </div>
                    <button ref={closeRef} type="button" onClick={onClose} aria-label="Cerrar recibo" className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-600"><X size={18} aria-hidden="true" /></button>
                </header>

                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-5">
                    <StackedBar parts={memberParts(member)} total={member.entitlement} height="h-3" label="Composición del recibo" />
                    {member.capital && <CapitalReceipt member={member} thresholdPercent={thresholdPercent} />}

                    <dl className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
                        <Line color={PART_COLORS.fee} label="Cuotas que ahorró" value={member.feeRefund}
                            note={(member.savingsUsed ?? 0) > 0.004 ? `Ya se descontaron ${money(member.savingsUsed ?? 0)} que usó para pagar egresos del grupo (Detalle de Capital).` : undefined} />
                        <div>
                            <Line color={PART_COLORS.interest} label="Interés ganado" value={member.interestRefund}
                                extra={member.story && (
                                    <button type="button" aria-expanded={storyOpen} onClick={() => setStoryOpen(o => !o)} className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-bold text-emerald-800 hover:underline sm:min-h-0 sm:text-xs">
                                        {storyOpen ? 'Ocultar cómo se calculó' : '¿Cómo se calculó?'}<ChevronDown size={13} className={storyOpen ? 'rotate-180' : ''} aria-hidden="true" />
                                    </button>
                                )} />
                            {member.story && storyOpen && (
                                <ol className="mx-4 mb-4 space-y-3 border-l-2 pl-4" style={{ borderColor: member.outcome === 'no-cumple' ? GROUP_COLORS['no-cumplen'] : GROUP_COLORS.cumplen }}>
                                    {member.story.steps.map((step, i) => (
                                        <li key={i} className="relative">
                                            <span aria-hidden="true" className="absolute -left-[1.4rem] top-0.5 flex size-4 items-center justify-center rounded-full bg-white font-mono text-[9px] font-bold text-slate-600 ring-2 ring-slate-200">{i + 1}</span>
                                            <p className="flex justify-between gap-3 text-sm font-semibold text-slate-900"><span>{step.title}</span>{step.amount !== undefined && <span className="font-mono tabular-nums">{money(step.amount)}</span>}</p>
                                            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{step.text}</p>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </div>
                        <Line color={PART_COLORS.agasajo} label="Agasajo" value={member.agasajoRefund} note={agasajoExcluded ? `Aportó ${money(member.agasajoEligible)}, pero el criterio actual no lo devuelve.` : undefined} />
                        {(member.extraRefund ?? 0) > 0.004 && <Line color={PART_COLORS.extra} label="Ahorro extra, completo" value={member.extraRefund!} />}
                        {(member.rewardAmount ?? 0) > 0.004 && <Line color={PART_COLORS.reward} label="Premio por buen desempeño" value={member.rewardAmount!} note={member.capital?.rewardReason ?? undefined} />}
                        {(member.recoveryAmount ?? 0) > 0.004 && <Line color={PART_COLORS.recovery} label="Cobrado después del cierre" value={member.recoveryAmount!} note="De un préstamo o actividad que había quedado pendiente." />}
                        <div className="flex items-baseline justify-between gap-3 bg-slate-50 px-4 py-3">
                            <dt className="text-sm font-bold text-slate-900">Total a recibir</dt>
                            <dd className="font-mono text-lg font-bold tabular-nums text-slate-950">{money(member.entitlement)}</dd>
                        </div>
                        {member.paid > 0.004 && <Line label="Ya entregado" value={-member.paid} />}
                        {member.paid > 0.004 && (
                            <div className="flex items-baseline justify-between gap-3 px-4 py-3">
                                <dt className="text-sm font-bold text-slate-900">Falta entregar</dt>
                                <dd className="font-mono text-lg font-bold tabular-nums text-emerald-800">{money(member.remaining)}</dd>
                            </div>
                        )}
                    </dl>

                    {frozen && Math.abs(member.interestDrift) > 0.009 && (
                        <p className="rounded-xl bg-sky-50 p-3 text-xs leading-relaxed text-sky-900">
                            Después de aprobar entraron cobros: con lo cobrado hoy su interés sería {money(member.interestRefund + member.interestDrift)}. Se entrega lo aprobado ({money(member.interestRefund)}).
                        </p>
                    )}
                    {member.outstandingDebt > 0.009 && (
                        <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />Todavía debe {money(member.outstandingDebt)} al grupo. Revísalo antes de entregarle dinero.</p>
                    )}

                    {own.length > 0 && (
                        <section>
                            <h4 className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">Entregas</h4>
                            <ul className="mt-2 space-y-2">
                                {own.map(p => (
                                    <li key={p.id} className={`rounded-xl border p-3 text-sm ${p.reversedAt ? 'border-slate-200 bg-slate-50 text-slate-500 line-through decoration-slate-400' : 'border-emerald-100 bg-emerald-50/50'}`}>
                                        <p className="flex justify-between gap-3 font-semibold"><span>{new Date(p.paidAt).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', year: 'numeric' })} · {methodLabel[p.method]}</span><span className="font-mono tabular-nums">{money(p.amount)}</span></p>
                                        <p className="mt-0.5 text-xs no-underline">{p.reversedAt ? `Revertida: ${p.reversalReason}` : p.notificationStatus === 'sent' ? 'Aviso enviado por WhatsApp' : p.notificationStatus === 'failed' ? 'El aviso falló · reintenta desde Entregas' : 'Aviso en cola'}</p>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </div>

                <footer className="space-y-2 border-t border-slate-200 p-4">
                    {frozen && member.remaining > 0.004 && (
                        <button type="button" onClick={() => onPrepare(member)} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"><HandCoins size={18} aria-hidden="true" />Registrar entrega de {money(member.remaining)}</button>
                    )}
                    {!frozen && member.remaining > 0.004 && (
                        <button type="button" onClick={() => onPreviewDraft(member)} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-bold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-700"><MessageCircle size={17} aria-hidden="true" />Ver el mensaje que recibirá</button>
                    )}
                    {member.status === 'suspended' && onOpenSuspensionDetails && (
                        <button type="button" onClick={() => onOpenSuspensionDetails(member.userId)} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold text-rose-800 hover:bg-rose-50"><ShieldAlert size={15} aria-hidden="true" />Ver detalle de la suspensión</button>
                    )}
                    {frozen && member.remaining <= 0.004 && member.paymentStatus === 'paid' && <p className="text-center text-sm font-bold text-emerald-700">Este socio ya recibió todo ✓</p>}
                </footer>
            </aside>
        </div>
    );
}

function Line({ label, value, color, note, extra }: { label: string; value: number; color?: string; note?: string; extra?: ReactNode }) {
    return (
        <div className="px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
                <dt className="flex items-center gap-2 text-sm text-slate-700">{color && <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: color }} />}{label}</dt>
                <dd className={`font-mono text-sm font-semibold tabular-nums ${value < 0 ? 'text-slate-500' : 'text-slate-900'}`}>{value < 0 ? `− ${money(-value)}` : money(value)}</dd>
            </div>
            {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
            {extra}
        </div>
    );
}
