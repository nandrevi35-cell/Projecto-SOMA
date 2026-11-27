"use client";

import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { BRAND, BUCKET_STYLE } from '@/lib/capitalBooks';
import { interestFlowGeometry, interestLanes, money, type CloseoutCapital } from '@/lib/closeoutCapital';
import { DotTexture, heroClass, panelClass, primaryButton } from '@/components/capital/visuals';

type Choice = 'all' | 'part' | 'none';

/**
 * Paso 1 del cierre 2027+ (docs/ahorro-extra.md §2.6–§2.7): de dónde salió el interés del año y a
 * dónde va, y qué hacer con lo prestado que no volvió (¿lo cubre el Fondo SOMA?).
 */
export function CapitalYearPanel({ capital, policy, frozen, saving, onSaveCoverage, onNext }: {
    capital: CloseoutCapital;
    policy: { thresholdPercent: number; bonusPercent: number };
    frozen: boolean;
    saving: boolean;
    onSaveCoverage: (coverage: Record<string, number>) => void;
    onNext: () => void;
}) {
    const lanes = interestLanes(capital, policy);
    const width = 330;
    const geo = useMemo(() => interestFlowGeometry(capital, width), [capital]);

    // Parte de lo guardado; el padre lo vuelve a montar (key) cuando cambia en el servidor.
    const [coverage, setCoverage] = useState<Record<string, number>>(() => Object.fromEntries(capital.ventures.map((v) => [v.key, v.covered])));
    const [choice, setChoice] = useState<Record<string, Choice>>(() => Object.fromEntries(
        capital.ventures.map((v) => [v.key, v.covered <= 0.004 ? 'none' : v.covered >= v.coverable - 0.004 ? 'all' : 'part']),
    ));
    const dirty = capital.ventures.some((v) => Math.abs((coverage[v.key] ?? 0) - v.covered) > 0.004);
    const totalCovered = Object.values(coverage).reduce((s, v) => s + (Number(v) || 0), 0);
    const fundAfter = capital.fund.before - totalCovered - capital.somaContribution;

    const pick = (key: string, next: Choice, coverable: number) => {
        setChoice((c) => ({ ...c, [key]: next }));
        setCoverage((c) => ({ ...c, [key]: next === 'all' ? coverable : next === 'none' ? 0 : Math.min(coverable, c[key] || Math.round(coverable * 50) / 100) }));
    };

    return (
        <div className="flex flex-col gap-5 text-[#13251A]">
            <section className={`${heroClass} bg-[#1E4D2B] px-4 pb-5 pt-6 sm:px-6`}>
                <DotTexture opacity={0.16} />
                <div className="relative">
                    <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#C9A24A]">Interés ganado en el ciclo</p>
                    <p className="font-display text-5xl font-extrabold leading-none tracking-tight">{money(capital.totalEarned)}</p>
                    <p className="mt-2 text-sm text-[#D9E5DC]">De préstamos y actividades. Así se reparte:</p>
                </div>
                {geo.top.length > 0 && (
                    <svg role="img" aria-label={`Flujo del interés: ${lanes.map((l) => `${l.title} ${money(l.amount)}`).join(', ')}`}
                        viewBox={`0 0 ${width} 210`} className="relative mx-auto mt-5 block w-full max-w-[420px]">
                        {geo.ribbons.map((rb) => (
                            <path key={rb.key} opacity={rb.color === BRAND.gold ? 0.9 : 0.5} fill={rb.color}
                                d={`M${rb.from[0]} 30 C${rb.from[0]} 100, ${rb.to[0]} 100, ${rb.to[0]} 168 L${rb.to[1]} 168 C${rb.to[1]} 100, ${rb.from[1]} 100, ${rb.from[1]} 30 Z`} />
                        ))}
                        {geo.top.map((t) => (
                            <g key={t.key}>
                                <rect x={t.x} y={4} width={Math.max(t.w - 1, 2)} height={26} rx={5} fill={t.color} />
                                {t.w > 52 && <text x={t.x + 7} y={22} fill="#F6F5F0" fontSize={12} fontWeight={700}>{t.label}</text>}
                            </g>
                        ))}
                        {geo.bottom.map((b) => (
                            <g key={b.key}>
                                <rect x={b.x} y={170} width={Math.max(b.w, 2)} height={30} rx={7} fill={b.key === 'rules' ? '#F6F5F0' : b.color} />
                                {b.w > 44 && <text x={b.x + 8} y={190} fill={b.key === 'rules' ? BRAND.ink : b.key === 'pool' ? BRAND.deep : '#F6F5F0'} fontSize={12} fontWeight={800}>{money(b.amount)}</text>}
                            </g>
                        ))}
                    </svg>
                )}
                <ul className="relative mt-4 grid gap-2 sm:grid-cols-2">
                    {lanes.map((l) => (
                        <li key={l.key} className="grid grid-cols-[12px_minmax(0,1fr)_auto] items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.07] px-3 py-2.5">
                            <span aria-hidden="true" className="mt-1 size-3 rounded" style={{ background: l.key === 'rules' ? '#F6F5F0' : l.color }} />
                            <span>
                                <span className="block text-sm font-bold">{l.title}</span>
                                <span className="block text-xs leading-snug text-[#D9E5DC]">{l.text}</span>
                            </span>
                            <span className="font-display text-base font-extrabold">{money(l.amount)}</span>
                        </li>
                    ))}
                </ul>
            </section>

            <section className={`${panelClass} flex flex-col gap-4 p-4 sm:p-5`} aria-labelledby="lost-title">
                <h3 id="lost-title" className="font-display text-xl font-extrabold">Dinero que no volvió</h3>
                {capital.ventures.length === 0 ? (
                    <p className="flex items-center gap-2 rounded-2xl bg-[#EEF4EF] p-3 text-sm font-semibold text-[#1E4D2B]">
                        <CheckCircle2 size={18} aria-hidden="true" /> Todo lo que se prestó e invirtió volvió completo.
                    </p>
                ) : (
                    <>
                        <p className="text-sm text-[#4B5A50]">
                            Lo que sigue afuera lo pierden quienes lo financiaron, en su porcentaje. El Fondo SOMA puede cubrirlo.
                            {!frozen && ' Si el deudor paga después del cierre, lo cubierto vuelve al fondo y el resto se entrega a los financiadores.'}
                        </p>
                        <ul className="flex flex-col gap-4">
                            {capital.ventures.map((v) => {
                                const shown = (['fee', 'agasajo', 'extra', 'soma'] as const).filter((b) => v.byBucket[b] > 0.004);
                                const c = choice[v.key] ?? 'none';
                                return (
                                    <li key={v.key} className="flex flex-col gap-3 rounded-2xl border border-[#E4E1D6] p-3">
                                        <div className="flex items-start gap-3">
                                            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#FCE8EC] text-[#9F1239]"><AlertTriangle size={20} aria-hidden="true" /></span>
                                            <div className="min-w-0">
                                                <p className="font-bold">{v.title}</p>
                                                <p className="text-sm text-[#4B5A50]">Faltan {money(v.pending)} de {money(v.principal)} · {v.financiers} {v.financiers === 1 ? 'financiador' : 'financiadores'}</p>
                                            </div>
                                        </div>
                                        <div role="img" aria-label={`Lo pusieron: ${shown.map((b) => `${BUCKET_STYLE[b].label} ${money(v.byBucket[b])}`).join(', ')}`} className="flex h-8 overflow-hidden rounded-xl">
                                            {shown.map((b) => (
                                                <span key={b} style={{ width: `${(v.byBucket[b] / v.pending) * 100}%`, background: BUCKET_STYLE[b].color }}
                                                    className="flex items-center overflow-hidden whitespace-nowrap px-2 text-xs font-extrabold text-white">
                                                    {(v.byBucket[b] / v.pending) > 0.18 ? `${BUCKET_STYLE[b].short} ${money(v.byBucket[b])}` : ''}
                                                </span>
                                            ))}
                                        </div>
                                        {frozen ? (
                                            <p className="text-sm font-semibold">{v.covered > 0.004 ? `El Fondo SOMA cubrió ${money(v.covered)}.` : 'No se cubrió con el Fondo SOMA.'}</p>
                                        ) : (
                                            <fieldset className="flex flex-col gap-2">
                                                <legend className="mb-2 text-sm font-extrabold">¿Lo cubre el Fondo SOMA?</legend>
                                                <div role="radiogroup" className="grid gap-2 sm:grid-cols-3">
                                                    {([['all', `Todo · ${money(v.coverable)}`], ['part', 'Una parte'], ['none', 'No cubrir']] as const).map(([key, label]) => (
                                                        <button key={key} type="button" role="radio" aria-checked={c === key} onClick={() => pick(v.key, key, v.coverable)}
                                                            className={`min-h-12 rounded-2xl border-2 px-3 text-left text-sm font-bold ${c === key ? 'border-[#1E4D2B] bg-[#EEF4EF]' : 'border-[#E4E1D6] bg-white'}`}>
                                                            {label}
                                                        </button>
                                                    ))}
                                                </div>
                                                {c === 'part' && (
                                                    <label className="flex items-center gap-2 text-sm font-bold">
                                                        Monto que cubre
                                                        <input type="number" min={0} max={v.coverable} step="0.01" inputMode="decimal" value={coverage[v.key] ?? 0}
                                                            onChange={(e) => setCoverage((cv) => ({ ...cv, [v.key]: Math.min(v.coverable, Math.max(0, Number(e.target.value) || 0)) }))}
                                                            className="min-h-11 w-32 rounded-xl border-2 border-[#E4E1D6] px-3 text-right text-base font-bold" />
                                                    </label>
                                                )}
                                            </fieldset>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                        <div className="flex flex-col gap-2 rounded-2xl bg-[#F6F5F0] p-3">
                            <div className="flex justify-between text-sm"><span className="text-[#4B5A50]">Fondo SOMA hoy</span><b>{money(capital.fund.before)}</b></div>
                            <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full bg-[#E4E1D6]">
                                {capital.fund.before > 0 && <>
                                    <span style={{ width: `${Math.max(0, fundAfter) / capital.fund.before * 100}%`, background: BRAND.forest }} />
                                    <span style={{ width: `${Math.min(totalCovered, capital.fund.before) / capital.fund.before * 100}%`, background: BRAND.gold }} />
                                </>}
                            </div>
                            <div className="flex justify-between text-sm"><span className="text-[#4B5A50]">Queda después de cubrir</span><b className={fundAfter < 0 ? 'text-[#9F1239]' : ''}>{money(fundAfter)}</b></div>
                            {fundAfter < -0.004 && <p className="text-sm font-semibold text-[#9F1239]">El Fondo SOMA no alcanza para cubrir todo eso.</p>}
                        </div>
                        {!frozen && (
                            <button type="button" className={primaryButton} disabled={saving || !dirty || fundAfter < -0.004} onClick={() => onSaveCoverage(coverage)}>
                                {saving ? 'Guardando…' : dirty ? 'Guardar cobertura' : 'Cobertura guardada'}
                            </button>
                        )}
                        {frozen && capital.lateRecovery > 0.004 && (
                            <p className="rounded-2xl bg-[#EEF4EF] p-3 text-sm font-semibold text-[#1E4D2B]">Después de aprobar se cobraron {money(capital.lateRecovery)} que se entregan a los financiadores.</p>
                        )}
                    </>
                )}
            </section>

            <p className="flex items-start gap-2 rounded-2xl bg-[#F5ECD3] p-3 text-sm text-[#5B430C]">
                <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                {frozen ? 'Estas cifras quedaron congeladas al aprobar el cierre.' : 'Nada de esto mueve dinero todavía. Al aprobar el cierre, las cifras se congelan.'}
            </p>
            <button type="button" onClick={onNext} className={primaryButton}>Seguir: premios</button>
        </div>
    );
}
