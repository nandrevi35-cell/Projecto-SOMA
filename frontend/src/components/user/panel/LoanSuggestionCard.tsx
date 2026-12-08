"use client";

import { useState } from 'react';
import { toast } from 'sonner';
import { Sprout } from 'lucide-react';
import { fmtMoney2 } from '@/lib/memberFinance';
import type { LoanRequestEligibility } from '@/lib/loanRequests';
import { about, ecShortDateTime, exclusionText, goalBar, optionTitle, type MemberGoalView, type SuggestedOption } from '@/lib/loanSuggestions';
import LoanRequestForm from '@/components/user/resumen/LoanRequestForm';
import { Card, Eyebrow } from './ui';

interface Props {
    view: MemberGoalView;
    eligibility: LoanRequestEligibility | null;
    currentTime: Date;
    onCreate: (form: { amount: number; termMonths: number; reason: string }) => Promise<void>;
    onCreated?: () => void;
}

const FOREST = '#1E4D2B';
const FOREST_SOFT = '#8DB39A';
const GOLD = '#C9A24A';

/** Barra del interés propio (pagado + por pagar) frente a la meta del umbral. */
export function GoalBar({ ownPaid, ownPending, goal, threshold }: { ownPaid: number; ownPending: number; goal: number; threshold: number }) {
    const bar = goalBar({ ownPaid, ownPending, goal });
    return (
        <div>
            <div className="relative h-4 rounded-full bg-[#EEECE4]" role="img"
                aria-label={`Pagado ${fmtMoney2(ownPaid)}, por pagar ${fmtMoney2(ownPending)}, meta del ${threshold} %: ${fmtMoney2(goal)}`}>
                <div className="absolute inset-y-0 left-0 flex overflow-hidden rounded-full" style={{ width: `${Math.min(100, bar.paid + bar.pending)}%` }}>
                    {bar.paid > 0 && <div className="grow-in h-full" style={{ width: `${(bar.paid / Math.max(0.1, bar.paid + bar.pending)) * 100}%`, background: FOREST }} />}
                    {bar.pending > 0 && <div className="grow-in h-full border-l-2 border-white" style={{ flex: 1, background: FOREST_SOFT }} />}
                </div>
                <div className="absolute -top-1 -bottom-1 w-[3px] rounded-full" style={{ left: `calc(${Math.min(100, bar.marker)}% - 1.5px)`, background: GOLD }} />
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs font-bold text-[#4B5A50]">
                <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-3 rounded-sm" style={{ background: FOREST }} />Pagado {fmtMoney2(ownPaid)}</span>
                {ownPending > 0 && <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-3 rounded-sm" style={{ background: FOREST_SOFT }} />Por pagar {fmtMoney2(ownPending)}</span>}
                <span className="flex items-center gap-1.5"><i className="inline-block h-3 w-[3px] rounded-full" style={{ background: GOLD }} />Meta {fmtMoney2(goal)}</span>
            </div>
        </div>
    );
}

/**
 * «Tu interés en diciembre» (docs/sugerencias-de-prestamo.md §5.1): cuánto interés debe pagar el
 * socio en sus propios préstamos para recibir completo el de sus ahorros, cuánto le falta y qué
 * préstamo lo cubre. «Pedir» abre la solicitud de siempre ya llena; nunca se crea nada solo.
 */
export default function LoanSuggestionCard({ view, eligibility, currentTime, onCreate, onCreated }: Props) {
    const [chosen, setChosen] = useState<SuggestedOption | null>(null);
    const m = view.member;
    if (!view.available || !m || m.status === 'suspended' || m.status === 'settled') return null;
    if (m.attributed <= 0) return null;
    const threshold = view.thresholdPercent;

    if (m.reaches) {
        return (
            <Card>
                <Eyebrow>Tu interés en diciembre</Eyebrow>
                <p className="mt-1 font-display text-xl font-extrabold tracking-tight">Ya llegas al {threshold} % ✓</p>
                <p className="mt-1 text-sm font-medium text-[#4B5A50]">
                    Tus ahorros van a ganar unos {about(m.attributed)} de interés este año, y con tus préstamos ya pagas lo necesario para recibirlo completo.
                </p>
                <div className="mt-4"><GoalBar ownPaid={m.ownPaid} ownPending={m.ownPending} goal={m.goal} threshold={threshold} /></div>
            </Card>
        );
    }

    const reason = m.excluded ? exclusionText(m.excluded, 'member') : null;
    // Las opciones solo llegan cuando SOMA le está proponiendo el préstamo a este socio (una
    // persona a la vez, docs/sugerencias-de-prestamo.md §6): son las mismas del WhatsApp.
    const canAsk = !m.excluded && !!m.offer && m.options.length > 0 && !!eligibility?.canRequest;
    const showOutcome = m.payoutIfReach != null && m.payoutIfNot != null && m.payoutIfReach > m.payoutIfNot;

    const create = async (form: { amount: number; termMonths: number; reason: string }) => {
        await onCreate(form);
        toast.success('Solicitud enviada. Te avisaremos por WhatsApp.');
        onCreated?.();
    };

    return (
        <Card>
            <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F5ECD3] text-[#7A5B12]"><Sprout className="h-5 w-5" /></div>
                <div className="min-w-0">
                    <Eyebrow>Tu interés en diciembre</Eyebrow>
                    <p className="mt-0.5 font-display text-xl font-extrabold leading-tight tracking-tight">Te faltan {fmtMoney2(m.gap)} para llegar al {threshold} %</p>
                </div>
            </div>
            <p className="mt-3 text-sm font-medium leading-relaxed text-[#4B5A50]">
                Tus ahorros de cuota y agasajo van a ganar unos {about(m.attributed)} de interés este año. Para recibirlo completo, tienes que pagar al menos {fmtMoney2(m.goal)} de interés en tus propios préstamos.
            </p>
            <div className="mt-4"><GoalBar ownPaid={m.ownPaid} ownPending={m.ownPending} goal={m.goal} threshold={threshold} /></div>

            {showOutcome && (
                <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-2xl bg-[#E7EFE6] px-3 py-2.5">
                        <p className="text-xs font-bold text-[#4B5A50]">Si llegas, recibirías unos</p>
                        <p className="font-display text-2xl font-extrabold text-[#1E4D2B]">{about(m.payoutIfReach)}</p>
                    </div>
                    <div className="rounded-2xl bg-[#F7EAE6] px-3 py-2.5">
                        <p className="text-xs font-bold text-[#4B5A50]">Si no llegas, unos</p>
                        <p className="font-display text-2xl font-extrabold text-[#9C3524]">{about(m.payoutIfNot)}</p>
                    </div>
                </div>
            )}

            {reason && <p className="mt-4 rounded-2xl border border-[#E4E1D6] bg-[#F6F5F0] px-4 py-3 text-sm font-medium text-[#4B5A50]">{reason}</p>}
            {!reason && !canAsk && (
                <p className="mt-4 rounded-2xl border border-[#E4E1D6] bg-[#F6F5F0] px-4 py-3 text-sm font-medium text-[#4B5A50]">
                    Si te interesa un préstamo, puedes pedirlo en «Solicitar préstamo», más abajo.
                </p>
            )}

            {canAsk && m.offer && (
                <div className="mt-4 space-y-2">
                    <p className="text-sm font-bold text-[#7A5B12]">Te reservamos {m.options.length > 1 ? 'uno de estos préstamos' : 'este préstamo'} hasta el {ecShortDateTime(m.offer.expiresAt)}:</p>
                    {m.options.map((o) => (
                        <div key={`${o.amount}-${o.termMonths}`} className="flex items-center justify-between gap-3 rounded-2xl border-[1.5px] border-[#E4E2DA] px-4 py-3">
                            <div className="min-w-0">
                                <p className="font-display text-lg font-extrabold">{optionTitle(o)}</p>
                                <p className="text-xs font-bold text-[#4B5A50]">
                                    {o.termMonths === 1 ? `Pago único ${fmtMoney2(o.monthly)}` : `${fmtMoney2(o.monthly)} al mes`} · interés {fmtMoney2(o.interest)}
                                    {!o.reachesGoal && ' · te acerca a la meta'}
                                </p>
                            </div>
                            <button type="button" onClick={() => setChosen(o)}
                                className="press min-h-11 shrink-0 rounded-xl bg-[#1E4D2B] px-4 text-sm font-extrabold text-white hover:bg-[#10301B]">
                                Pedir
                            </button>
                        </div>
                    ))}
                </div>
            )}

            <p className="mt-3 text-xs font-medium leading-relaxed text-[#6B776F]">
                Es una estimación con lo que el grupo presta hoy: cambia si se presta más o menos. «Pedir» abre la solicitud ya llena y la administración la revisa como siempre.
            </p>

            {chosen && eligibility && (
                <LoanRequestForm
                    onClose={() => setChosen(null)}
                    eligibility={eligibility}
                    currentTime={currentTime}
                    onSubmit={create}
                    initial={{ amount: chosen.amount, termMonths: chosen.termMonths }}
                />
            )}
        </Card>
    );
}
