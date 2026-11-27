"use client";

import { BUCKET_STYLE } from '@/lib/capitalBooks';
import { capitalReceipt, money, receiptBars, type CapitalReceiptMember } from '@/lib/closeoutCapital';

/**
 * Recibo de un socio 2027+ (docs/ahorro-extra.md §2.6): cada barra suma o resta desde donde terminó
 * la anterior, así se ve de dónde sale cada dólar y cuánto se fue al premio o se perdió.
 */
export function CapitalReceipt({ member, thresholdPercent }: { member: CapitalReceiptMember; thresholdPercent: number }) {
    const { steps, total } = capitalReceipt(member, { thresholdPercent });
    if (!member.capital || !steps.length) return null;
    const bars = receiptBars(steps);
    const buckets = (['fee', 'agasajo', 'extra'] as const).map((b) => ({ key: b, ...member.capital!.buckets[b] }));
    return (
        <section aria-labelledby="capital-receipt-title" className="flex flex-col gap-4 text-[#13251A]">
            <div>
                <h4 id="capital-receipt-title" className="font-display text-lg font-extrabold">De dónde sale cada dólar</h4>
                <p className="text-xs text-[#4B5A50]">Cada barra suma o resta desde donde terminó la anterior.</p>
            </div>
            <ol className="flex flex-col gap-3">
                {steps.map((s, i) => (
                    <li key={s.key} className="flex flex-col gap-1">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="text-sm font-semibold leading-snug">{s.label}</span>
                            <span className={`whitespace-nowrap font-display text-base font-extrabold ${s.delta < 0 ? 'text-[#9F1239]' : ''}`}>
                                {s.delta < 0 ? '−' : '+'}{money(Math.abs(s.delta))}
                            </span>
                        </div>
                        <div aria-hidden="true" className="relative h-3 rounded-full bg-[#F1EFE8]">
                            <span className="absolute inset-y-0 rounded-full" style={{ left: `${bars[i].left}%`, width: `${bars[i].width}%`, background: s.delta < 0 ? '#E11D48' : s.color }} />
                        </div>
                        {s.note && <span className="text-xs leading-snug text-[#4B5A50]">{s.note}</span>}
                    </li>
                ))}
            </ol>
            <div className="flex items-baseline justify-between border-t border-dashed border-[#E4E1D6] pt-3">
                <span className="font-extrabold">Total</span>
                <span className="font-display text-xl font-extrabold">{money(total)}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
                {buckets.map((b) => (
                    <article key={b.key} className="flex flex-col gap-0.5 rounded-2xl border-t-[6px] bg-white p-2.5 shadow-sm" style={{ borderTopColor: BUCKET_STYLE[b.key].color }}>
                        <p className="text-xs font-extrabold uppercase tracking-wide text-[#4B5A50]">{BUCKET_STYLE[b.key].short}</p>
                        <p className="font-display text-base font-extrabold">{money(b.contributed)}</p>
                        <p className="text-xs font-bold text-[#7A5B12]">ganó {money(b.earned)}</p>
                        <p className="text-xs leading-snug text-[#4B5A50]">{b.key === 'extra' ? 'Se entrega completo' : 'Pasa por las normas'}</p>
                    </article>
                ))}
            </div>
        </section>
    );
}
