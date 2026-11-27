'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import { BRAND, BUCKET_STYLE, bucketColumns, memberBars, money, moneyShort, sumBuckets, type CapitalBucket, type GroupBooks } from '@/lib/capitalBooks';
import { BucketRing, CapitalDialog, DotTexture, Donut, heroClass, panelClass } from '@/components/capital/visuals';
import VentureDetailDialog from './VentureDetailDialog';

const DONUT_COLORS: Record<string, string> = { extra: '#6E9BE0', fee: '#5DBB85', agasajo: '#C7A6E3', soma: '#C9C3B2' };

export default function CapitalOverview({ books, onChanged }: { books: GroupBooks; onChanged: () => void }) {
    const [venture, setVenture] = useState<GroupBooks['ventures'][number] | null>(null);
    const [memberId, setMemberId] = useState<string | null>(null);

    const donut = useMemo(() => ([
        { key: 'extra', label: 'Ahorro extra', value: books.totals.extra.free, color: DONUT_COLORS.extra },
        { key: 'fee', label: 'Cuota', value: books.totals.fee.free, color: DONUT_COLORS.fee },
        { key: 'agasajo', label: 'Agasajo', value: books.totals.agasajo.free, color: DONUT_COLORS.agasajo },
        { key: 'soma', label: 'Fondo SOMA', value: Math.max(0, books.somaFund.free), color: DONUT_COLORS.soma },
    ]), [books]);
    const columns = useMemo(() => bucketColumns(books.totals, 180), [books]);
    const bars = useMemo(() => memberBars(books.members), [books]);
    const outside = books.totals.fee.lent + books.totals.agasajo.lent + books.totals.extra.lent + books.somaFund.lent;
    const earned = books.totals.fee.earned + books.totals.agasajo.earned + books.totals.extra.earned + books.somaFund.earned;
    const member = books.members.find((m) => m.userId === memberId) ?? null;

    return (
        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
            {books.cycleClosed && (
                <p className="rounded-2xl bg-[#F5ECD3] p-3 text-sm font-semibold text-[#5B430C] lg:col-span-2">
                    El cierre del ciclo ya se aprobó. Estas cifras son las de antes de las entregas; lo que falta entregar a cada socio está en Resumen → Cierre del ciclo.
                </p>
            )}
            <section className={`${heroClass} bg-[#1E4D2B] p-5 sm:p-6`}>
                <DotTexture />
                <p className="relative text-xs font-bold uppercase tracking-[0.08em] text-[#C9A24A]">La caja, por dueño</p>
                <div className="relative mt-3 flex flex-col items-center gap-5 sm:flex-row">
                    <Donut parts={donut} label={`Caja de ${money(books.cash)}: ${donut.map((d) => `${d.label} ${money(d.value)}`).join(', ')}`}>
                        <span className="font-display text-3xl font-extrabold leading-none">{moneyShort(Math.round(books.cash))}</span>
                        <span className="mt-1 text-xs text-[#D9E5DC]">en caja hoy</span>
                    </Donut>
                    <ul className="grid w-full flex-1 grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-1">
                        {donut.map((d) => (
                            <li key={d.key} className="flex flex-col">
                                <span className="flex items-center gap-2 text-xs text-[#D9E5DC]"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: d.color }} />{d.label}</span>
                                <span className="pl-[18px] font-display text-lg font-bold">{money(d.value)}</span>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="relative mt-5 grid grid-cols-2 gap-3">
                    <div className="rounded-[18px] border border-white/15 bg-white/[0.08] p-3">
                        <p className="text-xs text-[#D9E5DC]">Afuera, trabajando</p>
                        <p className="mt-0.5 font-display text-2xl font-bold">{money(outside)}</p>
                    </div>
                    <div className="rounded-[18px] bg-[#C9A24A] p-3 text-[#10301B]">
                        <p className="text-xs font-semibold">Ganado en {books.cycleYear}</p>
                        <p className="mt-0.5 font-display text-2xl font-extrabold">+{money(earned)}</p>
                    </div>
                </div>
                {books.warnings.length > 0 && (
                    <div role="alert" className="relative mt-4 flex gap-3 rounded-[18px] bg-[#FCE8EC] p-3 text-sm text-[#7F1730]">
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                        <p>Hay {books.warnings.length === 1 ? 'una bolsa' : `${books.warnings.length} bolsas`} con saldo negativo ({books.warnings.map((w) => `${w.name}: ${BUCKET_STYLE[w.bucket].short} ${money(w.free)}`).join(', ')}). Se borró dinero que ya estaba prestado; revisa los comprobantes.</p>
                    </div>
                )}
            </section>

            <section className={`${panelClass} p-5`}>
                <h2 className="font-display text-xl font-extrabold">Las tres bolsas</h2>
                <p className="mt-1 text-sm text-[#4B5A50]">Abajo lo aportado, en dorado lo ganado, rayado lo que está afuera.</p>
                <div className="mt-4 grid h-[220px] grid-cols-3 items-end gap-4 border-b-2 border-[#E4E1D6] px-2">
                    {columns.map((c) => {
                        const s = BUCKET_STYLE[c.bucket];
                        return (
                            <div key={c.bucket} className="flex flex-col">
                                <span className="mb-1.5 text-center font-display text-[15px] font-extrabold">{moneyShort(Math.round(c.total))}</span>
                                {c.lentPx > 0 && <span className="rounded-t-xl border-2 border-b-0 border-dashed" style={{ height: c.lentPx, borderColor: s.color, background: `repeating-linear-gradient(45deg, ${s.soft} 0 6px, #fff 6px 10px)` }} />}
                                {c.earnedPx > 0 && <span style={{ height: c.earnedPx, background: BRAND.gold }} className={c.lentPx > 0 ? '' : 'rounded-t-xl'} />}
                                <span style={{ height: c.ownPx, background: s.color }} className={c.lentPx + c.earnedPx > 0 ? '' : 'rounded-t-xl'} />
                            </div>
                        );
                    })}
                </div>
                <div className="grid grid-cols-3 gap-4 px-2 pt-2 text-center">
                    {columns.map((c) => (
                        <div key={c.bucket} className="flex flex-col gap-0.5">
                            <span className="text-sm font-bold">{BUCKET_STYLE[c.bucket].short}</span>
                            <span className="text-xs text-[#4B5A50]">afuera {money(c.lent)}</span>
                            <span className="text-xs font-bold text-[#7A5B12]">+{money(c.earned)}</span>
                        </div>
                    ))}
                </div>
                <div className="mt-4 flex items-center gap-3 rounded-2xl bg-[#F1F0EA] px-3 py-2.5">
                    <span className="h-3 w-3 rounded-[3px] bg-[#8A8F86]" />
                    <span className="flex-1 text-sm"><b>Fondo SOMA</b> · multas y movimientos, no se reparte</span>
                    <span className="font-display font-extrabold">{money(books.somaFund.free)}</span>
                </div>
            </section>

            <section className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between px-1">
                    <h2 className="font-display text-xl font-extrabold">Socios</h2>
                    <span className="flex gap-3 text-xs text-[#4B5A50]">
                        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[3px] bg-[#1E4D2B]" />en caja</span>
                        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[3px] bg-[#B7CDBE]" />afuera</span>
                    </span>
                </div>
                <div className={`${panelClass} px-4 py-1`}>
                    {bars.map((m) => (
                        <button key={m.userId} type="button" onClick={() => setMemberId(m.userId)} className="flex w-full flex-col gap-2 border-b border-[#F1F0EA] py-3 text-left last:border-0">
                            <span className="flex w-full items-center gap-2">
                                <span className="min-w-0 flex-1 break-words text-[15px] font-bold capitalize leading-tight">{m.name.toLowerCase()}</span>
                                {m.openWithdrawal && <span className="rounded-full bg-[#E9EFF8] px-2 py-0.5 text-xs font-bold text-[#1B3B6E]">retiro</span>}
                                {m.earned > 0 && <span className="rounded-full bg-[#F5ECD3] px-2 py-0.5 text-xs font-extrabold text-[#7A5B12]">+{money(m.earned)}</span>}
                                <span className="min-w-[80px] text-right font-display text-[17px] font-extrabold">{money(m.total)}</span>
                                <ChevronRight className="h-4 w-4 shrink-0 text-[#9AA79E]" aria-hidden="true" />
                            </span>
                            <span className="flex h-3 overflow-hidden rounded-full" style={{ width: `${m.widthPct}%` }}>
                                <span className="bg-[#1E4D2B]" style={{ width: `${m.freePct}%` }} />
                                <span className="flex-1 bg-[#B7CDBE]" />
                            </span>
                        </button>
                    ))}
                    {bars.length === 0 && <p className="py-6 text-center text-sm text-[#4B5A50]">Todavía no hay aportes este año.</p>}
                </div>
            </section>

            <section className="flex flex-col gap-3">
                <h2 className="px-1 font-display text-xl font-extrabold">Dinero afuera</h2>
                {books.ventures.length === 0 ? (
                    <p className={`${panelClass} p-5 text-sm text-[#4B5A50]`}>Aún no hay préstamos ni actividades financiados con las bolsas.</p>
                ) : (
                    <div className="grid grid-cols-2 gap-3">
                        {books.ventures.map((v) => {
                            const pct = v.principal > 0 ? v.capitalReturned / v.principal : 0;
                            const gainPct = v.principal > 0 ? v.earned / v.principal : 0;
                            const c = 2 * Math.PI * 26;
                            return (
                                <button key={`${v.kind}-${v.id}`} type="button" onClick={() => setVenture(v)} className={`${panelClass} flex flex-col gap-2 p-4 text-left`}>
                                    <svg role="img" aria-label={`Recuperado ${Math.round(pct * 100)} %`} width="64" height="64" viewBox="0 0 64 64">
                                        <circle cx="32" cy="32" r="26" fill="none" stroke="#ECEAE2" strokeWidth="8" />
                                        <circle cx="32" cy="32" r="26" fill="none" stroke={BRAND.forest} strokeWidth="8" strokeDasharray={`${(Math.min(1, pct) * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 32 32)" />
                                        {gainPct > 0 && <circle cx="32" cy="32" r="26" fill="none" stroke={BRAND.gold} strokeWidth="8" strokeDasharray={`${(Math.min(1, gainPct) * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 32 32)" />}
                                        <text x="32" y="37" textAnchor="middle" className="font-display" style={{ fontSize: 13, fontWeight: 800 }} fill={BRAND.ink}>{gainPct > 0 ? `+${Math.round(gainPct * 100)} %` : `${Math.round(pct * 100)} %`}</text>
                                    </svg>
                                    <span className="text-xs font-semibold text-[#4B5A50]">{v.kind === 'activity' ? 'Actividad' : 'Préstamo'} · {v.date ? new Date(v.date).toLocaleDateString('es-EC', { day: 'numeric', month: 'short' }) : ''}</span>
                                    <span className="line-clamp-2 text-sm font-bold">{v.title}</span>
                                    <span className="font-display text-xl font-extrabold">{money(v.principal)}</span>
                                    <span className={`text-xs font-bold ${v.earned > 0 ? 'text-[#7A5B12]' : 'text-[#4B5A50]'}`}>{v.earned > 0 ? `ganó +${money(v.earned)}` : `recuperado ${money(v.capitalReturned)}`}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </section>

            {venture && <VentureDetailDialog venture={venture} onClose={() => setVenture(null)} onChanged={onChanged} />}
            {member && (
                <CapitalDialog title={member.name.toLowerCase().replace(/\b\p{L}/gu, (l) => l.toUpperCase())} subtitle={`${money(sumBuckets(member.buckets, 'free') + sumBuckets(member.buckets, 'lent'))} en el grupo · ganó ${money(sumBuckets(member.buckets, 'earned'))}`} onClose={() => setMemberId(null)}>
                    <div className="grid grid-cols-3 gap-2">
                        {(['extra', 'fee', 'agasajo'] as CapitalBucket[]).map((bucket) => (
                            <div key={bucket} className="flex flex-col items-center gap-1 rounded-[22px] bg-white p-3">
                                <BucketRing bucket={bucket} money={member.buckets[bucket]} />
                                <span className="text-xs font-bold uppercase tracking-wide text-[#4B5A50]">{BUCKET_STYLE[bucket].short}</span>
                                <span className="font-display text-lg font-extrabold">{money(member.buckets[bucket].free + member.buckets[bucket].lent)}</span>
                                <span className="text-xs text-[#4B5A50]">caja {money(member.buckets[bucket].free)}</span>
                                <span className="text-xs font-bold text-[#7A5B12]">+{money(member.buckets[bucket].earned)}</span>
                            </div>
                        ))}
                    </div>
                </CapitalDialog>
            )}
        </div>
    );
}
