'use client';

import { useState } from 'react';
import { CheckCircle2, ChevronDown } from 'lucide-react';
import { agasajoNote, closeoutLines, deliveredShare, METHOD_LABEL, moneyEs, type MemberCloseout } from '@/lib/memberCloseout';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import { CapitalReceipt } from '@/components/admin/groups/[slug]/annual-cycle/CapitalReceipt';

const day = (iso: string) => new Date(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', timeZone: 'America/Guayaquil' });

/**
 * "Tu cierre del año": lo que le toca al socio en diciembre, de dónde sale y lo que ya recibió.
 * Aparece solo con el cierre aprobado (antes los montos cambian con cada cobro). Mismo texto del
 * interés que el WhatsApp del cierre (lo arma el backend).
 */
export default function MemberCloseoutCard({ data }: { data: MemberCloseout }) {
    const [why, setWhy] = useState(false);
    const [receipt, setReceipt] = useState(false);
    const m = data.member;
    if (data.status !== 'frozen' || !m || m.entitlement <= 0.004) return null;

    const lines = closeoutLines(m);
    const note = agasajoNote(m);
    const share = deliveredShare(m);
    const done = m.remaining <= 0.004;
    const [whole, cents] = moneyEs(m.entitlement).split('.');

    return (
        <section aria-labelledby="closeout-card-title" className="flex flex-col gap-3 text-[#13251A]">
            <div className={`${heroClass} bg-[#1E4D2B] px-5 pb-5 pt-6`}>
                <DotTexture opacity={0.16} />
                <div className="relative">
                    <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.08em] text-[#C9A24A]">
                        <span id="closeout-card-title">Tu cierre del año {data.year}</span>
                    </p>
                    <p className="mt-1 text-sm text-[#D9E5DC]">Te corresponden</p>
                    <p className="font-display text-5xl font-extrabold leading-none tracking-tight">
                        {whole}<span className="text-2xl opacity-75">.{cents}</span>
                    </p>
                    <div className="mt-4" aria-hidden="true">
                        <div className="h-3 overflow-hidden rounded-full bg-white/15">
                            <span className="block h-full rounded-full bg-[#C9A24A]" style={{ width: `${share}%` }} />
                        </div>
                    </div>
                    {done ? (
                        <p className="mt-2 flex items-center gap-2 text-sm font-bold"><CheckCircle2 size={18} aria-hidden="true" /> Ya recibiste todo. ¡Gracias por este año!</p>
                    ) : (
                        <p className="mt-2 text-sm">
                            {m.paid > 0.004 ? <>Ya recibiste <b>{moneyEs(m.paid)}</b> · </> : null}
                            Falta entregarte <b className="text-[#F5ECD3]">{moneyEs(m.remaining)}</b>
                        </p>
                    )}
                </div>
            </div>

            <div className={`${panelClass} flex flex-col gap-3 p-4`}>
                <ul className="flex flex-col divide-y divide-[#EFEDE6]">
                    {lines.map((line) => (
                        <li key={line.key} className="flex items-center gap-3 py-2.5">
                            <span aria-hidden="true" className="size-3 shrink-0 rounded" style={{ background: line.color }} />
                            <span className="flex-1 text-[15px]">{line.label}</span>
                            <span className="font-display text-base font-extrabold">{moneyEs(line.amount)}</span>
                        </li>
                    ))}
                </ul>
                {note && <p className="rounded-2xl bg-[#F6F5F0] p-3 text-sm text-[#4B5A50]">{note}</p>}

                {m.capital && (
                    <div>
                        <button type="button" aria-expanded={receipt} onClick={() => setReceipt((v) => !v)}
                            className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-bold text-[#1E4D2B]">
                            De dónde sale cada dólar <ChevronDown size={18} className={receipt ? 'rotate-180' : ''} aria-hidden="true" />
                        </button>
                        {receipt && <div className="pt-2"><CapitalReceipt member={{ ...m, capital: m.capital ?? undefined }} thresholdPercent={data.thresholdPercent ?? 65} /></div>}
                    </div>
                )}

                {(data.interestLines?.length ?? 0) > 0 && (
                    <div>
                        <button type="button" aria-expanded={why} onClick={() => setWhy((v) => !v)}
                            className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-bold text-[#1E4D2B]">
                            ¿Por qué recibes ese interés? <ChevronDown size={18} className={why ? 'rotate-180' : ''} aria-hidden="true" />
                        </button>
                        {why && (
                            <ol className="flex flex-col gap-2 border-l-2 border-[#C9A24A] pl-3 text-sm leading-relaxed text-[#13251A]">
                                {data.interestLines!.map((line, i) => <li key={i}>{line}</li>)}
                            </ol>
                        )}
                    </div>
                )}

                {(data.payouts?.length ?? 0) > 0 && (
                    <div className="flex flex-col gap-1.5 border-t border-[#EFEDE6] pt-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-[#4B5A50]">Lo que ya recibiste</p>
                        {data.payouts!.map((p, i) => (
                            <p key={i} className="flex justify-between gap-3 text-sm">
                                <span>{day(p.paidAt)} · {METHOD_LABEL[p.method]}</span>
                                <b>{moneyEs(p.amount)}</b>
                            </p>
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
}
