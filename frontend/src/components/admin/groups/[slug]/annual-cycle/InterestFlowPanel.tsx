"use client";

import { ArrowDown, CheckCircle2, Info, Settings2, Users } from 'lucide-react';
import { interestFlow, type DistributionReport } from '@/lib/annualCycle';
import { roundMoney } from '@/utils/money';
import { GROUP_COLORS, Legend, StackedBar, money, type BarPart } from './cycleUi';

/**
 * El reparto del interés contado como una historia: cuánto se ganó, cuánto le tocaba a cada
 * grupo por lo que ahorró, cuánto recibe al final y por qué cambió.
 */
export function InterestFlowPanel({ report, loading, mode, setMode, onAdjust, onSeeMembers }: {
    report: DistributionReport | null;
    loading: boolean;
    mode: 'current' | 'future';
    setMode: (mode: 'current' | 'future') => void;
    onAdjust: () => void;
    onSeeMembers: () => void;
}) {
    if (loading) return <div role="status" className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Calculando el reparto…</div>;
    if (!report) return <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">No se pudo cargar el reparto de intereses. Cierra y vuelve a abrir.</div>;

    const scenario = report[mode];
    const flow = interestFlow(scenario);
    const threshold = scenario.policy?.thresholdPercent ?? 65;
    const retention = scenario.policy?.suspensionRetentionPercent ?? 50;
    const [cumplen, noCumplen] = flow.groups;
    const bar = (pick: 'attributed' | 'payout'): BarPart[] => [
        ...flow.groups.map(g => ({ key: g.key, label: g.label, value: g[pick], color: GROUP_COLORS[g.key] })),
        ...(flow.unallocated > 0.004 ? [{ key: 'none', label: 'Sin asignar', value: flow.unallocated, color: '#94a3b8' }] : []),
    ];
    const distributed = roundMoney(flow.groups.reduce((s, g) => s + g.payout, 0));
    const difference = roundMoney(flow.fund - distributed - flow.unallocated);

    return (
        <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <p className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-500">Interés ganado en préstamos</p>
                        <p className="mt-1 font-mono text-4xl font-bold tracking-tight text-slate-950 tabular-nums">{money(flow.fund)}</p>
                        <p className="mt-1 text-sm text-slate-600">
                            {mode === 'current'
                                ? <>Ya cobrado{report.totalInterestPending > 0.004 && <> · faltan cobrar {money(report.totalInterestPending)}</>}</>
                                : 'Si se cobra todo lo pendiente del año'}
                        </p>
                    </div>
                    <div className="flex flex-col items-stretch gap-2 sm:items-end">
                        <div className="flex rounded-xl bg-slate-100 p-1" role="group" aria-label="Escenario">
                            {([['current', 'Lo cobrado'], ['future', '¿Y si se cobra todo?']] as const).map(([value, label]) => (
                                <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={`min-h-11 flex-1 rounded-lg px-3 py-2 text-sm sm:min-h-0 sm:flex-none sm:text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-emerald-700 ${mode === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{label}</button>
                            ))}
                        </div>
                        <button type="button" onClick={onAdjust} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-sm sm:min-h-0 sm:text-xs font-bold text-amber-800 hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-amber-600"><Settings2 size={14} aria-hidden="true" />Ajustar simulación</button>
                    </div>
                </div>
                {mode === 'future' && <p className="mt-4 flex gap-2 rounded-xl bg-sky-50 p-3 text-xs leading-relaxed text-sky-900"><Info size={15} className="mt-0.5 shrink-0" aria-hidden="true" />Solo es una proyección. Lo que se devuelve a cada socio en el cierre usa «Lo cobrado».</p>}

                {scenario.calculationMode === 'no-contributions' ? (
                    <p className="mt-6 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">No hay ahorro registrado, así que el interés queda sin asignar.</p>
                ) : (
                    <div className="mt-7 space-y-2">
                        <FlowRow title="1 · Según lo que ahorró cada uno" hint="Así quedaría si todos se llevaran interés en proporción a su ahorro." parts={bar('attributed')} total={flow.fund} />
                        <div className="flex items-center gap-3 py-2 pl-1">
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500"><ArrowDown size={16} aria-hidden="true" /></span>
                            <p className="text-sm text-slate-700">
                                {flow.moved > 0.004
                                    ? <>Se mueven <strong className="font-mono">{money(flow.moved)}</strong> de quienes no movieron el dinero del grupo hacia quienes sí.</>
                                    : 'Nadie cede ni recibe: el reparto final coincide con lo ahorrado.'}
                            </p>
                        </div>
                        <FlowRow title="2 · Lo que recibe al final" hint="Después de aplicar el mínimo, el bono y la retención a suspendidos." parts={bar('payout')} total={flow.fund} />
                        <div className="pt-3"><Legend parts={bar('payout')} /></div>
                    </div>
                )}
            </div>

            {scenario.calculationMode === 'proportional-fallback' && (
                <p role="status" className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><Info size={17} className="mt-0.5 shrink-0" aria-hidden="true" />Este año nadie llegó al mínimo, o aplicarlo le quitaba base a quien sí llegó. Por eso se repartió todo en proporción al ahorro.</p>
            )}

            <div className="grid gap-3 md:grid-cols-3">
                <RuleCard n={1} title="Se reparte según lo ahorrado" color="#475569">
                    Cuotas y agasajo de cada socio, comparados con el total del grupo, deciden cuánto interés le toca.
                </RuleCard>
                <RuleCard n={2} title={`Quien cumple el ${threshold} % conserva todo`} color={GROUP_COLORS.cumplen} count={cumplen.count}>
                    Si pagó en sus préstamos al menos el {threshold} % de lo que le toca, se lo queda y suma lo que cedieron los demás.
                </RuleCard>
                <RuleCard n={3} title="Quien no cumple recibe lo suyo + bono" color={GROUP_COLORS['no-cumplen']} count={noCumplen.count}>
                    Recibe el interés que pagó en sus préstamos más un bono de {money(scenario.bonus)}. El resto pasa a quienes cumplieron.
                </RuleCard>
            </div>
            {flow.suspendedCount > 0 && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-relaxed text-rose-950">
                    <strong>{flow.suspendedCount} {flow.suspendedCount === 1 ? 'socio suspendido' : 'socios suspendidos'}:</strong> se les retiene el {retention} % del interés ({money(flow.withheld)}), que se reparte por igual entre los activos que cumplen
                    {scenario.suspensionUnallocated > 0.004 && <> ({money(scenario.suspensionUnallocated)} quedaron sin quién lo reciba)</>}.
                </p>
            )}

            <div className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5 text-white sm:flex-row sm:items-center sm:justify-between">
                <div className="font-mono text-sm tabular-nums">
                    <span className="text-slate-300">Ganado</span> {money(flow.fund)} <span className="text-slate-500">=</span> <span className="text-slate-300">repartido</span> {money(distributed)}
                    {flow.unallocated > 0.004 && <> <span className="text-slate-500">+</span> <span className="text-slate-300">sin asignar</span> {money(flow.unallocated)}</>}
                    <p className={`mt-1 font-sans text-xs ${Math.abs(difference) < 0.01 ? 'text-emerald-300' : 'text-amber-300'}`}>
                        {Math.abs(difference) < 0.01 ? <><CheckCircle2 size={13} className="mr-1 inline" aria-hidden="true" />Cuadra al centavo</> : <>Diferencia de {money(Math.abs(difference))}</>}
                    </p>
                </div>
                <button type="button" onClick={onSeeMembers} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"><Users size={16} aria-hidden="true" />Ver socio por socio</button>
            </div>
        </div>
    );
}

function FlowRow({ title, hint, parts, total }: { title: string; hint: string; parts: BarPart[]; total: number }) {
    return (
        <div>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
                <p className="text-sm font-bold text-slate-900">{title}</p>
                <p className="text-xs text-slate-500">{hint}</p>
            </div>
            <StackedBar parts={parts} total={total} height="h-9" label={title} />
            <div className="mt-1.5 flex gap-[2px] text-[11px] font-semibold text-slate-700">
                {parts.filter(p => p.value > 0.004).map(p => (
                    <span key={p.key} style={{ width: `${(p.value / total) * 100}%` }} className="min-w-0 truncate font-mono tabular-nums">{money(p.value)}</span>
                ))}
            </div>
        </div>
    );
}

function RuleCard({ n, title, color, count, children }: { n: number; title: string; color: string; count?: number; children: React.ReactNode }) {
    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-4" style={{ borderTop: `4px solid ${color}` }}>
            <div className="flex items-center justify-between gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-slate-100 font-mono text-xs font-bold text-slate-700">{n}</span>
                {count !== undefined && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">{count} {count === 1 ? 'socio' : 'socios'}</span>}
            </div>
            <p className="mt-2 text-sm font-bold text-slate-900">{title}</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{children}</p>
        </div>
    );
}
