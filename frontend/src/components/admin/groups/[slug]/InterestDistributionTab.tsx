import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, ChevronDown, Info, Settings2 } from 'lucide-react';
import InterestAdjustmentsModal from './InterestAdjustmentsModal';
import SomaSelect from '@/components/ui/SomaSelect';
import { filterAndSortInterestMembers, interestVariation, type InterestSortKey, type MembershipFilter, type QualificationFilter, type SortDirection } from '@/lib/interestDistributionView';

interface Member {
    userId: string; fullName: string; status: string; feeContributions: number; agasajoContributions: number;
    feePercentage: number; agasajoPercentage: number; feeInterest: number; agasajoInterest: number;
    attributedInterest: number; personalThreshold: number; interestGenerated: number; interestPending: number;
    ownInterestConsidered: number; ahorro: number; reachesThreshold: boolean; bonus: number; payout: number;
    interestBeforeSuspension: number; suspensionWithheld: number; suspensionRedistribution: number;
}
interface Scenario {
    totalInterest: number; feeFund: number; agasajoFund: number; totalFeeContributions: number;
    totalAgasajoContributions: number; bonus: number; calculationMode: 'standard' | 'proportional-fallback' | 'no-contributions';
    suspensionWithheld: number; suspensionRedistributed: number; suspensionUnallocated: number;
    unallocatedInterest: number; distribution: Member[];
}
interface Report { year: number; totalMembers: number; totalInterestCollected: number; totalInterestPending: number; asOf?: string; current: Scenario; future: Scenario; }
const fmt = (n: number) => `$${n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number) => `${n.toLocaleString('es-EC', { maximumFractionDigits: 2 })} %`;

export default function InterestDistributionTab({ groupId, cycleYear, onOpenSuspensionDetails }: { groupId?: string; cycleYear?: number; onOpenSuspensionDetails?: (memberId: string) => void }) {
    const year = cycleYear ?? new Date().getFullYear();
    const [report, setReport] = useState<Report | null>(null);
    const [loading, setLoading] = useState(true);
    const [mode, setMode] = useState<'current' | 'future'>('current');
    const [expanded, setExpanded] = useState<string | null>(null);
    const [adjustmentsOpen, setAdjustmentsOpen] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [qualification, setQualification] = useState<QualificationFilter>('all');
    const [membership, setMembership] = useState<MembershipFilter>('all');
    const [sortKey, setSortKey] = useState<InterestSortKey>('fullName');
    const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

    useEffect(() => {
        if (!groupId) return;
        let cancelled = false;
        fetch(`/api/admin/charges/group/${groupId}/distribution/${year}`)
            .then(response => { if (!response.ok) throw new Error('Distribution unavailable'); return response.json(); })
            .then(data => { if (!cancelled) setReport(data); })
            .catch(error => { console.error(error); if (!cancelled) setReport(null); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [groupId, year, refresh]);

    useEffect(() => {
        const onChange = (event: Event) => {
            const detail = (event as CustomEvent<{ groupId: string; year: number }>).detail;
            if (detail?.groupId === groupId && detail.year === year) { setLoading(true); setExpanded(null); setRefresh(value => value + 1); }
        };
        window.addEventListener('interest-simulation-adjustments-changed', onChange);
        return () => window.removeEventListener('interest-simulation-adjustments-changed', onChange);
    }, [groupId, year]);

    const scenario = report?.[mode];
    const totals = useMemo(() => {
        if (!scenario) return null;
        const paid = scenario.distribution.reduce((sum, member) => sum + member.payout, 0);
        const released = scenario.distribution.reduce((sum, member) => sum + Math.max(0, -interestVariation(member)), 0);
        const received = scenario.distribution.reduce((sum, member) => sum + Math.max(0, interestVariation(member)), 0);
        return {
            paid, contributors: scenario.distribution.filter(member => member.attributedInterest > 0).length,
            qualifiers: scenario.distribution.filter(member => member.reachesThreshold).length,
            released: Math.round(released * 100) / 100,
            received: Math.round(received * 100) / 100,
            difference: Math.round((scenario.totalInterest - paid - scenario.unallocatedInterest) * 100) / 100,
        };
    }, [scenario]);
    const visibleMembers = useMemo(() => scenario ? filterAndSortInterestMembers(scenario.distribution, qualification, membership, sortKey, sortDirection) : [], [scenario, qualification, membership, sortKey, sortDirection]);
    const totalContributions = scenario ? scenario.totalFeeContributions + scenario.totalAgasajoContributions : 0;
    const feeRatio = scenario && totalContributions ? scenario.totalFeeContributions / totalContributions * 100 : 0;
    const changeSort = (next: InterestSortKey) => {
        if (sortKey === next) setSortDirection(direction => direction === 'asc' ? 'desc' : 'asc');
        else { setSortKey(next); setSortDirection(next === 'fullName' || next === 'reachesThreshold' ? 'asc' : 'desc'); }
    };
    const directionLabel = sortKey === 'fullName'
        ? sortDirection === 'asc' ? 'A → Z' : 'Z → A'
        : sortKey === 'reachesThreshold'
            ? sortDirection === 'asc' ? 'No cumple primero' : 'Cumple primero'
            : sortDirection === 'asc' ? 'Menor → mayor' : 'Mayor → menor';

    return <section className="mx-auto max-w-7xl space-y-5 pb-10 text-slate-800">
        <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div><p className="text-[11px] font-black uppercase tracking-[0.23em] text-emerald-700">Libro mayor · {year}</p><h2 className="mt-2 text-3xl font-black tracking-tight">Repartición anual de intereses</h2><p className="mt-1 text-sm text-slate-500">De dónde proviene el fondo, a quién corresponde y cómo se aplica el 65 %.</p></div>
            <span className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 font-mono text-sm font-bold text-emerald-900">Ene–Dic {year}</span>
        </header>

        {loading ? <div role="status" className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">Calculando reparto…</div>
            : !report || !scenario || !totals ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-sm text-rose-800">No se pudo cargar la distribución de {year}. Vuelve a intentarlo.</div>
                : <>
                    <div className="overflow-hidden rounded-[1.75rem] bg-[#142b31] text-white shadow-lg shadow-slate-200">
                        <div className="grid gap-6 p-6 md:grid-cols-[1fr_auto] md:p-8"><div><p className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-300">Fondo considerado · {mode === 'future' ? 'proyección' : 'cobrado'}</p><p className="mt-2 font-mono text-4xl font-bold tracking-tight sm:text-5xl">{fmt(scenario.totalInterest)}</p><p className="mt-2 max-w-xl text-sm text-slate-300">{mode === 'future' ? 'Interés cobrado + pendiente activo + ajustes de simulación.' : 'Interés cobrado y ajustes de simulación.'} No mueve efectivo ni capital disponible.</p></div><div className="flex h-fit rounded-xl bg-white/10 p-1" role="group" aria-label="Escenario"><button aria-pressed={mode === 'current'} onClick={() => setMode('current')} className={`rounded-lg px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-emerald-300 ${mode === 'current' ? 'bg-white text-[#142b31]' : 'text-slate-200 hover:bg-white/10'}`}>Con lo cobrado</button><button aria-pressed={mode === 'future'} onClick={() => setMode('future')} className={`rounded-lg px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-emerald-300 ${mode === 'future' ? 'bg-white text-[#142b31]' : 'text-slate-200 hover:bg-white/10'}`}>Proyección</button></div></div>
                        <div className="grid gap-px bg-white/10 sm:grid-cols-3"><Fact label="Ya cobrado" value={fmt(report.totalInterestCollected)} /><Fact label="Aún pendiente" value={fmt(report.totalInterestPending)} /><Fact label="Socios con aportes" value={`${totals.contributors} / ${report.totalMembers}`} /></div>
                    </div>

                    <button onClick={() => setAdjustmentsOpen(true)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-black text-amber-800 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-600"><Settings2 size={16} />Ajustar simulación de intereses</button>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex flex-wrap items-baseline justify-between gap-3"><div><p className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Origen del fondo</p><h3 className="mt-1 text-xl font-black">Dos aportes, un solo interés</h3></div><span className="font-mono text-sm text-slate-500">Base aportada: {fmt(totalContributions)}</span></div>
                        {totalContributions > 0 ? <><div className="mt-5 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-label={`Cuotas ${pct(feeRatio)}; agasajo ${pct(100 - feeRatio)}`}><span style={{ width: `${feeRatio}%` }} className="bg-emerald-600" /><span className="flex-1 bg-amber-400" /></div><div className="mt-4 grid gap-3 sm:grid-cols-2"><Origin label="Cuotas" tone="emerald" contributed={scenario.totalFeeContributions} interest={scenario.feeFund} total={scenario.totalInterest} /><Origin label="Agasajo" tone="amber" contributed={scenario.totalAgasajoContributions} interest={scenario.agasajoFund} total={scenario.totalInterest} /></div></> : <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">No hay aportes históricos registrados. El fondo permanece sin asignar.</p>}
                    </div>

                    {scenario.suspensionWithheld > 0 && <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950" role="status"><p className="font-black">Regla final para socios suspendidos · 50 % del interés asignado</p><p className="mt-1 leading-6">Retenido: <strong>{fmt(scenario.suspensionWithheld)}</strong> · Repartido por igual entre activos que cumplen el 65 %: <strong>{fmt(scenario.suspensionRedistributed)}</strong>{scenario.suspensionUnallocated > 0 && <> · Sin receptor elegible: <strong>{fmt(scenario.suspensionUnallocated)}</strong></>}.</p></div>}

                    {scenario.calculationMode !== 'standard' && <div role="status" className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><Info size={17} className="mt-0.5 shrink-0" />{scenario.calculationMode === 'no-contributions' ? `Sin aportes no se reparte el fondo: ${fmt(scenario.unallocatedInterest)} quedan sin asignar.` : 'No hubo socios que cumplieran el umbral, o el pago a quienes no lo cumplieron requería reducir la base de quienes sí cumplieron. Se aplicó el reparto proporcional a los aportes para conservar el total.'}</div>}

                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                        <div className="border-b border-slate-200 p-5 sm:px-6">
                            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-emerald-700">Resultado individual</p>
                            <h3 className="mt-1 text-xl font-black">De lo atribuido a lo recibido</h3>
                            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">La base conserva la proporción de cuotas y agasajo. Quien cumple mantiene esa base y recibe una parte igual del excedente, antes de aplicar la regla de suspensión. <span className="font-semibold text-slate-800">{totals.qualifiers} cumplen el mínimo del 65 %.</span></p>
                            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl bg-slate-50 px-4 py-3 text-sm">
                                <span className="text-slate-600">Ajuste neto del grupo</span>
                                <span className="font-mono font-bold tabular-nums text-amber-800">−{fmt(totals.released)} cedidos</span>
                                <span className="hidden text-slate-300 sm:inline">→</span>
                                <span className="font-mono font-bold tabular-nums text-emerald-800">+{fmt(totals.received)} recibidos</span>
                            </div>
                            <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1.2fr_auto] xl:items-end">
                                <SomaSelect label="Regla del 65 %" value={qualification} onChange={value => setQualification(value as QualificationFilter)} options={[{ value: 'all', label: 'Todos' }, { value: 'qualifies', label: 'Cumple' }, { value: 'does-not-qualify', label: 'No cumple' }]} />
                                <SomaSelect label="Estado del socio" value={membership} onChange={value => setMembership(value as MembershipFilter)} options={[{ value: 'all', label: 'Todos' }, { value: 'active', label: 'Activo' }, { value: 'suspended', label: 'Suspendido' }]} />
                                <SomaSelect label="Ordenar por" value={sortKey} onChange={value => changeSort(value as InterestSortKey)} options={[{ value: 'fullName', label: 'Apellidos - Nombres' }, { value: 'contributions', label: 'Aportes' }, { value: 'attributedInterest', label: 'Base atribuida' }, { value: 'ownInterestConsidered', label: 'Interés de préstamos' }, { value: 'personalThreshold', label: 'Mínimo 65 %' }, { value: 'reachesThreshold', label: 'Cumplimiento' }, { value: 'variation', label: 'Variación neta' }, { value: 'payout', label: 'Recibe al final' }]} />
                                <button type="button" onClick={() => setSortDirection(direction => direction === 'asc' ? 'desc' : 'asc')} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:border-emerald-300 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-600" aria-label={`Invertir orden: ${directionLabel}`}>{sortDirection === 'asc' ? <ArrowUp size={15} /> : <ArrowDown size={15} />}{directionLabel}</button>
                            </div>
                            <p role="status" className="mt-3 text-xs text-slate-500">Mostrando {visibleMembers.length} de {scenario.distribution.length} socios. Los totales siempre corresponden al grupo completo.</p>
                        </div>
                        <div className="hidden xl:block">
                            <table className="w-full table-fixed text-sm">
                                <colgroup><col className="w-[30%]" /><col className="w-[18%]" /><col className="w-[21%]" /><col className="w-[16%]" /><col className="w-[15%]" /></colgroup>
                                <thead className="border-y border-slate-200 bg-slate-50/80 text-[11px] font-bold text-slate-600"><tr>
                                    <SortTh label="Socio" field="fullName" active={sortKey} direction={sortDirection} onSort={changeSort} first />
                                    <SortTh label="Base atribuida" field="attributedInterest" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Regla del 65 %" field="reachesThreshold" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Variación" field="variation" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Recibe al final" field="payout" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                </tr></thead>
                                <tbody className="divide-y divide-slate-100">
                                    {visibleMembers.map(member => {
                                        const open = expanded === member.userId;
                                        return <React.Fragment key={member.userId}>
                                            <tr className={`transition-colors ${open ? 'bg-emerald-50/60' : 'hover:bg-slate-50/80'}`}>
                                                <td className="px-5 py-4 align-middle"><button aria-expanded={open} aria-controls={`interest-desktop-${member.userId}`} onClick={() => setExpanded(open ? null : member.userId)} className="flex w-full min-w-0 items-center gap-3 rounded text-left focus-visible:outline-2 focus-visible:outline-emerald-600"><span className="min-w-0 flex-1"><span className="block break-words font-semibold leading-5 text-slate-900">{member.fullName}</span><span className={`mt-1 block text-xs ${member.status === 'suspended' ? 'font-bold text-rose-700' : 'text-slate-500'}`}>{member.status === 'suspended' ? 'Suspendido · interés al 50 %' : 'Ver desglose'}</span></span><ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} /></button>{member.status === 'suspended' && onOpenSuspensionDetails && <button type="button" onClick={() => onOpenSuspensionDetails(member.userId)} className="mt-2 rounded-lg px-2 py-1 text-xs font-bold text-rose-800 underline underline-offset-2 hover:bg-rose-100">Ver detalle de suspensión</button>}</td>
                                                <td className="px-4 py-4 text-right align-middle"><span className="block font-mono text-base font-bold tabular-nums text-slate-900">{fmt(member.attributedInterest)}</span><span className="mt-1 block text-xs text-slate-500">{fmt(member.feeContributions)} + {fmt(member.agasajoContributions)}</span></td>
                                                <td className="px-4 py-4 text-right align-middle"><RuleBadge qualifies={member.reachesThreshold} /><span className="mt-1.5 block text-xs text-slate-600">{fmt(member.ownInterestConsidered)} de {fmt(member.personalThreshold)}</span></td>
                                                <td className="px-4 py-4 text-right align-middle"><Variation value={interestVariation(member)} commonExtra={scenario.calculationMode === 'standard' && member.status === 'active' && member.reachesThreshold} /></td>
                                                <td className="px-5 py-4 text-right align-middle"><span className="font-mono text-base font-bold tabular-nums text-emerald-900">{fmt(member.payout)}</span></td>
                                            </tr>
                                            {open && <tr id={`interest-desktop-${member.userId}`} className="bg-emerald-50/60"><td colSpan={5} className="px-5 pb-5"><MemberDetail member={member} scenario={scenario} /></td></tr>}
                                        </React.Fragment>;
                                    })}
                                    {visibleMembers.length === 0 && <tr><td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">Ningún socio coincide con estos filtros.</td></tr>}
                                </tbody>
                                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold"><tr><td className="px-5 py-4 text-slate-800">Total del grupo</td><td className="px-4 py-4 text-right font-mono tabular-nums">{fmt(scenario.totalInterest - scenario.unallocatedInterest)}</td><td /><td className="px-4 py-4 text-right font-mono tabular-nums">{fmt(Math.round((totals.received - totals.released) * 100) / 100)}</td><td className="px-5 py-4 text-right font-mono tabular-nums text-emerald-900">{fmt(totals.paid)}</td></tr></tfoot>
                            </table>
                        </div>
                        <div className="divide-y divide-slate-100 xl:hidden">
                            {visibleMembers.map(member => {
                                const open = expanded === member.userId;
                                return <article key={member.userId} className="p-4 sm:p-5">
                                    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h4 className="font-bold leading-5 text-slate-900">{member.fullName}</h4>{member.status === 'suspended' && <p className="mt-1 text-xs font-bold text-rose-700">Suspendido · interés al 50 %; aporte histórico vigente</p>}{member.status === 'suspended' && onOpenSuspensionDetails && <button type="button" onClick={() => onOpenSuspensionDetails(member.userId)} className="mt-2 rounded-lg px-2 py-1 text-xs font-bold text-rose-800 underline underline-offset-2 hover:bg-rose-100">Ver detalle de suspensión</button>}</div><RuleBadge qualifies={member.reachesThreshold} /></div>
                                    <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3"><MobileAmount label="Base" value={fmt(member.attributedInterest)} /><div className="border-x border-slate-200 px-2 text-center"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{scenario.calculationMode === 'standard' && member.status === 'active' && member.reachesThreshold ? 'Extras' : 'Variación'}</p><Variation value={interestVariation(member)} compact /></div><MobileAmount label="Final" value={fmt(member.payout)} strong /></div>
                                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600"><span>Préstamos {fmt(member.ownInterestConsidered)} · mínimo {fmt(member.personalThreshold)}</span><button type="button" aria-expanded={open} aria-controls={`interest-mobile-${member.userId}`} onClick={() => setExpanded(open ? null : member.userId)} className="inline-flex items-center gap-1 rounded px-1 py-1 font-bold text-emerald-800 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-600">{open ? 'Ocultar cálculo' : 'Ver cálculo'}<ChevronDown size={15} className={open ? 'rotate-180' : ''} /></button></div>
                                    {open && <div id={`interest-mobile-${member.userId}`} className="mt-4"><MemberDetail member={member} scenario={scenario} /></div>}
                                </article>;
                            })}
                            {visibleMembers.length === 0 && <p className="px-5 py-10 text-center text-sm text-slate-500">Ningún socio coincide con estos filtros.</p>}
                            <div className="grid grid-cols-2 gap-3 bg-slate-50 px-5 py-4 text-sm"><div><p className="text-xs text-slate-500">Base del grupo</p><p className="font-mono font-bold tabular-nums">{fmt(scenario.totalInterest - scenario.unallocatedInterest)}</p></div><div className="text-right"><p className="text-xs text-slate-500">Reparto final</p><p className="font-mono font-bold tabular-nums text-emerald-900">{fmt(totals.paid)}</p></div></div>
                        </div>
                        <p className="border-t border-slate-100 px-5 py-3 text-xs leading-5 text-slate-500">Base atribuida = interés proporcional por aportes. En el reparto ordinario, quienes cumplen conservan esa base y reciben un extra común igual (salvo centavos de redondeo). Después, el interés final de cada suspendido se reduce al 50 % y lo retenido se reparte solo entre activos que cumplen. La variación compara la base con el resultado final.</p>
                    </div>

                    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]"><div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-600"><h3 className="font-black text-slate-900">Cómo se decide</h3><p className="mt-2">El fondo se divide entre cuotas y agasajo según sus aportes históricos. Cada socio recibe una atribución proporcional dentro de cada origen; quien no aportó agasajo no recibe base atribuida de esa parte.</p><p className="mt-2">Después se compara el interés de sus propios préstamos con el <strong>65 % de su interés atribuido</strong>. Si no alcanza, la regla ordinaria le asigna ese interés más un bono de {fmt(scenario.bonus)}. Quienes cumplen conservan su base y se reparten por igual el excedente cedido. Al final, cada suspendido recibe el 50 % de su interés resultante y la otra mitad se distribuye por igual entre activos que cumplen. Los traspasos por liquidación no borran aportes históricos.</p></div><div className="rounded-2xl bg-[#142b31] p-5 text-white"><p className="text-[11px] font-black uppercase tracking-[0.16em] text-emerald-300">Conciliación</p><div className="mt-4 space-y-2 font-mono text-sm"><Line label="Fondo" value={fmt(scenario.totalInterest)} /><Line label="Repartido" value={fmt(totals.paid)} /><Line label="Sin asignar" value={fmt(scenario.unallocatedInterest)} /></div><p className={`mt-4 border-t border-white/20 pt-3 text-xs ${totals.difference === 0 ? 'text-emerald-300' : 'text-amber-300'}`}>{totals.difference === 0 ? <CheckCircle2 size={14} className="mr-1 inline" /> : <Info size={14} className="mr-1 inline" />}Diferencia: {fmt(Math.abs(totals.difference))}</p><p className="mt-3 text-xs text-slate-300">Consulta simulada. No registra pagos ni modifica capital disponible.</p></div></div>
                </>}
        {groupId && <InterestAdjustmentsModal isOpen={adjustmentsOpen} onClose={() => setAdjustmentsOpen(false)} groupId={groupId} year={year} />}
    </section>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div className="bg-[#1b373c] px-6 py-4"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">{label}</p><p className="mt-1 font-mono text-lg font-bold">{value}</p></div>; }
function Origin({ label, tone, contributed, interest, total }: { label: string; tone: 'emerald' | 'amber'; contributed: number; interest: number; total: number }) { return <div className={`rounded-xl border-l-4 p-4 ${tone === 'emerald' ? 'border-emerald-600 bg-emerald-50/70' : 'border-amber-400 bg-amber-50/70'}`}><div className="flex justify-between gap-2"><p className="text-xs font-black uppercase tracking-widest">{label}</p><span className="font-mono text-xs">{pct(total ? interest / total * 100 : 0)}</span></div><p className="mt-3 font-mono text-2xl font-bold">{fmt(interest)}</p><p className="mt-1 text-xs text-slate-600">Desde {fmt(contributed)} aportados</p></div>; }
function SortTh({ label, field, active, direction, onSort, first = false }: { label: string; field: InterestSortKey; active: InterestSortKey; direction: SortDirection; onSort: (key: InterestSortKey) => void; first?: boolean }) {
    const selected = active === field;
    return <th scope="col" aria-sort={selected ? direction === 'asc' ? 'ascending' : 'descending' : 'none'} className={`px-4 py-3 ${first ? 'text-left' : 'text-right'}`}><button onClick={() => onSort(field)} className={`inline-flex items-center gap-1 rounded text-left leading-4 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600 ${selected ? 'text-emerald-800' : ''}`}>{label}{selected ? direction === 'asc' ? <ArrowUp size={13} className="shrink-0" /> : <ArrowDown size={13} className="shrink-0" /> : <ArrowUpDown size={13} className="shrink-0" />}</button></th>;
}
function RuleBadge({ qualifies }: { qualifies: boolean }) { return <span className={`inline-flex whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-bold ${qualifies ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>{qualifies ? 'Cumple' : 'No cumple'}</span>; }
function Variation({ value, compact = false, commonExtra = false }: { value: number; compact?: boolean; commonExtra?: boolean }) { return <span className={`inline-block whitespace-nowrap font-mono font-bold tabular-nums ${compact ? 'text-xs sm:text-sm' : 'text-base'} ${value > 0 ? 'text-emerald-800' : value < 0 ? 'text-amber-800' : 'text-slate-600'}`}>{value > 0 ? '+' : value < 0 ? '−' : ''}{fmt(Math.abs(value))}{!compact && <span className="mt-0.5 block font-sans text-[11px] font-medium">{commonExtra ? 'Extras recibidos' : value > 0 ? 'Recibe neto' : value < 0 ? 'Cede neto' : 'Sin cambio'}</span>}</span>; }
function MobileAmount({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) { return <div className="min-w-0 text-center"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className={`mt-1 font-mono text-xs font-bold tabular-nums sm:text-sm ${strong ? 'text-emerald-900' : 'text-slate-800'}`}>{value}</p></div>; }
function Line({ label, value }: { label: string; value: string }) { return <div className="flex justify-between gap-4"><span className="text-slate-300">{label}</span><span>{value}</span></div>; }
function MemberDetail({ member, scenario }: { member: Member; scenario: Scenario }) {
    const variation = interestVariation(member);
    const normalExtra = Math.round((member.interestBeforeSuspension - member.attributedInterest) * 100) / 100;
    const outcome = scenario.calculationMode !== 'standard'
        ? `Se aplicó el reparto proporcional excepcional: ${fmt(member.interestBeforeSuspension)} antes de la regla de suspensión.`
        : member.attributedInterest === 0
            ? 'Sin aportes históricos, no participa en este reparto.'
            : member.reachesThreshold
                ? `Cumplió. Conserva sus ${fmt(member.attributedInterest)} atribuidos por aportes y recibe ${fmt(Math.max(0, normalExtra))} del excedente común. Antes de suspensión: ${fmt(member.interestBeforeSuspension)}.`
                : `No cumplió. Recibe ${fmt(member.ownInterestConsidered)} de interés de sus préstamos + ${fmt(member.bonus)} de bono = ${fmt(member.interestBeforeSuspension)} antes de suspensión.`;
    const variationText = member.status === 'suspended'
        ? `Por suspensión se retienen ${fmt(member.suspensionWithheld)} (50 % de ${fmt(member.interestBeforeSuspension)}). Recibe ${fmt(member.payout)}.`
        : member.suspensionRedistribution > 0
            ? `Recibe ${fmt(member.suspensionRedistribution)} adicionales de intereses retenidos a suspendidos. Total final: ${fmt(member.payout)}.`
            : variation < 0
        ? `Cede ${fmt(Math.abs(variation))} netos al fondo común respecto de su base.`
        : variation > 0
            ? `Recibe ${fmt(variation)} netos adicionales respecto de su base.`
            : 'Su resultado coincide con la base atribuida; no hay variación neta.';
    return <div className="rounded-xl border border-emerald-100 bg-white p-4 text-sm text-slate-700 shadow-sm">
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-800">Así se calculó para {member.fullName}</p>
        <ol className="mt-4 grid gap-4 lg:grid-cols-4">
            <li><StepNumber number={1} /><p className="mt-2 font-bold">Base por aportes</p><p className="mt-1 leading-relaxed">Cuotas {fmt(member.feeInterest)} ({pct(member.feePercentage)}) + agasajo {fmt(member.agasajoInterest)} ({pct(member.agasajoPercentage)}) = <strong>{fmt(member.attributedInterest)}</strong>.</p></li>
            <li><StepNumber number={2} /><p className="mt-2 font-bold">Prueba del 65 %</p><p className="mt-1 leading-relaxed">Sus préstamos aportaron {fmt(member.ownInterestConsidered)}; necesitaba {fmt(member.personalThreshold)}. <strong>{member.reachesThreshold ? 'Sí cumple.' : 'No cumple.'}</strong></p></li>
            <li><StepNumber number={3} /><p className="mt-2 font-bold">Regla de reparto</p><p className="mt-1 leading-relaxed">{outcome}</p></li>
            <li><StepNumber number={4} /><p className="mt-2 font-bold">Diferencia final</p><p className="mt-1 leading-relaxed"><strong>{fmt(member.attributedInterest)}</strong> de base → <strong>{fmt(member.payout)}</strong> finales. {variationText}</p></li>
        </ol>
        <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">La regla de suspensión se aplica después del reparto ordinario y no reduce los aportes históricos. El interés retenido se reparte solo entre activos que cumplen el 65 %, con posible ajuste de un centavo. Ahorro reclamable, separado: {fmt(member.ahorro)}.</p>
    </div>;
}
function StepNumber({ number }: { number: number }) { return <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#142b31] font-mono text-xs font-bold text-white">{number}</span>; }
