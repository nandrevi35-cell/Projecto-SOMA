import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, CheckCircle2, ChevronDown, Info, Settings2 } from 'lucide-react';
import InterestAdjustmentsModal from './InterestAdjustmentsModal';
import { filterAndSortInterestMembers, interestVariation, type InterestSortKey, type MembershipFilter, type QualificationFilter, type SortDirection } from '@/lib/interestDistributionView';

interface Member {
    userId: string; fullName: string; status: string; feeContributions: number; agasajoContributions: number;
    feePercentage: number; agasajoPercentage: number; feeInterest: number; agasajoInterest: number;
    attributedInterest: number; personalThreshold: number; interestGenerated: number; interestPending: number;
    ownInterestConsidered: number; ahorro: number; reachesThreshold: boolean; bonus: number; payout: number;
}
interface Scenario {
    totalInterest: number; feeFund: number; agasajoFund: number; totalFeeContributions: number;
    totalAgasajoContributions: number; bonus: number; calculationMode: 'standard' | 'proportional-fallback' | 'no-contributions';
    unallocatedInterest: number; distribution: Member[];
}
interface Report { year: number; totalMembers: number; totalInterestCollected: number; totalInterestPending: number; asOf?: string; current: Scenario; future: Scenario; }
const fmt = (n: number) => `$${n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number) => `${n.toLocaleString('es-EC', { maximumFractionDigits: 2 })} %`;

export default function InterestDistributionTab({ groupId }: { groupId?: string }) {
    const [year, setYear] = useState(() => new Date().getFullYear());
    const [report, setReport] = useState<Report | null>(null);
    const [loading, setLoading] = useState(true);
    const [mode, setMode] = useState<'current' | 'future'>('current');
    const [expanded, setExpanded] = useState<string | null>(null);
    const [adjustmentsOpen, setAdjustmentsOpen] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [qualification, setQualification] = useState<QualificationFilter>('all');
    const [membership, setMembership] = useState<MembershipFilter>('all');
    const [sortKey, setSortKey] = useState<InterestSortKey>('attributedInterest');
    const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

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
    const changeYear = (next: number) => { setLoading(true); setExpanded(null); setYear(next); };
    const changeSort = (next: InterestSortKey) => {
        if (sortKey === next) setSortDirection(direction => direction === 'asc' ? 'desc' : 'asc');
        else { setSortKey(next); setSortDirection(next === 'fullName' || next === 'reachesThreshold' ? 'asc' : 'desc'); }
    };

    return <section className="mx-auto max-w-7xl space-y-5 pb-10 text-slate-800">
        <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div><p className="text-[11px] font-black uppercase tracking-[0.23em] text-emerald-700">Libro mayor · {year}</p><h2 className="mt-2 text-3xl font-black tracking-tight">Repartición anual de intereses</h2><p className="mt-1 text-sm text-slate-500">De dónde proviene el fondo, a quién corresponde y cómo se aplica el 65 %.</p></div>
            <nav aria-label="Seleccionar año" className="flex w-fit items-center rounded-xl border border-slate-200 bg-white p-1 shadow-sm"><button aria-label="Año anterior" onClick={() => changeYear(year - 1)} className="rounded-lg p-2 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-600"><ArrowLeft size={16} /></button><span className="min-w-20 text-center font-mono text-sm font-bold">{year}</span><button aria-label="Año siguiente" onClick={() => changeYear(year + 1)} className="rounded-lg p-2 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-600"><ArrowRight size={16} /></button></nav>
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

                    {scenario.calculationMode !== 'standard' && <div role="status" className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><Info size={17} className="mt-0.5 shrink-0" />{scenario.calculationMode === 'no-contributions' ? `Sin aportes no se reparte el fondo: ${fmt(scenario.unallocatedInterest)} quedan sin asignar.` : 'No hubo socios que cumplieran el umbral, o el pago a quienes no lo cumplieron excedía el fondo. Se aplicó el reparto proporcional a los aportes para conservar el total.'}</div>}

                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                        <div className="border-b border-slate-200 p-5 sm:px-6">
                            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-emerald-700">Resultado individual</p>
                            <h3 className="mt-1 text-xl font-black">De lo atribuido a lo recibido</h3>
                            <p className="mt-1 text-sm text-slate-500">{totals.qualifiers} cumplen el umbral personal. “Debía recibir” es la base proporcional antes de aplicar la regla, no un pago garantizado. La variación muestra lo que cada socio cede o recibe neto.</p>
                            <div className="mt-4 grid gap-2 sm:grid-cols-2">
                                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wider text-amber-800">Cedido al fondo común</p><p className="mt-1 font-mono text-xl font-bold text-amber-900">{fmt(totals.released)}</p></div>
                                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3"><p className="text-[10px] font-black uppercase tracking-wider text-emerald-800">Recibido adicionalmente</p><p className="mt-1 font-mono text-xl font-bold text-emerald-900">{fmt(totals.received)}</p></div>
                            </div>
                            <div className="mt-4 flex flex-wrap items-end gap-3">
                                <label className="text-xs font-bold text-slate-600">Regla del 65 %<select value={qualification} onChange={event => setQualification(event.target.value as QualificationFilter)} className="mt-1 block min-w-40 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-600"><option value="all">Todos</option><option value="qualifies">Cumple</option><option value="does-not-qualify">No cumple</option></select></label>
                                <label className="text-xs font-bold text-slate-600">Estado del socio<select value={membership} onChange={event => setMembership(event.target.value as MembershipFilter)} className="mt-1 block min-w-40 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-600"><option value="all">Todos</option><option value="active">Activo</option><option value="suspended">Suspendido</option></select></label>
                                <p role="status" className="pb-2 text-xs text-slate-500">{visibleMembers.length} de {scenario.distribution.length} socios visibles · Pulsa un encabezado para ordenar</p>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[1200px] text-left text-sm">
                                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500"><tr>
                                    <SortTh label="Socio" field="fullName" active={sortKey} direction={sortDirection} onSort={changeSort} first />
                                    <SortTh label="Aportes" field="contributions" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Debía recibir" field="attributedInterest" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Interés préstamos" field="ownInterestConsidered" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Mínimo 65 %" field="personalThreshold" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Estado" field="reachesThreshold" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Variación neta" field="variation" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                    <SortTh label="Recibe al final" field="payout" active={sortKey} direction={sortDirection} onSort={changeSort} />
                                </tr></thead>
                                <tbody className="divide-y divide-slate-100">
                                    {visibleMembers.map(member => {
                                        const open = expanded === member.userId;
                                        const variation = interestVariation(member);
                                        return <React.Fragment key={member.userId}>
                                            <tr className={open ? 'bg-emerald-50/40' : 'hover:bg-slate-50'}>
                                                <td className="px-5 py-4"><button aria-expanded={open} aria-controls={`interest-member-${member.userId}`} onClick={() => setExpanded(open ? null : member.userId)} className="flex w-full items-center gap-2 text-left font-bold focus-visible:outline-2 focus-visible:outline-emerald-600"><ChevronDown size={16} className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} /><span>{member.fullName}<span className="mt-0.5 block text-[11px] font-medium text-slate-500">{member.status === 'suspended' ? 'Suspendido · aporte histórico vigente' : member.attributedInterest > 0 ? 'Aportante' : 'Sin aportes registrados'}</span></span></button></td>
                                                <Td>{fmt(member.feeContributions)} / {fmt(member.agasajoContributions)}</Td>
                                                <Td strong>{fmt(member.attributedInterest)}</Td>
                                                <Td>{fmt(member.ownInterestConsidered)}</Td>
                                                <Td>{fmt(member.personalThreshold)}</Td>
                                                <td className="px-5 py-4 text-right"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${member.reachesThreshold ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{member.reachesThreshold ? 'Cumple' : 'No cumple'}</span></td>
                                                <td className={`px-5 py-4 text-right font-mono font-bold ${variation > 0 ? 'text-emerald-700' : variation < 0 ? 'text-amber-800' : 'text-slate-500'}`}><span>{variation > 0 ? '+' : variation < 0 ? '−' : ''}{fmt(Math.abs(variation))}</span><span className="block text-[10px] font-medium">{variation > 0 ? 'Recibe neto' : variation < 0 ? 'Cede neto' : 'Sin cambio'}</span></td>
                                                <Td strong>{fmt(member.payout)}</Td>
                                            </tr>
                                            {open && <tr id={`interest-member-${member.userId}`} className="bg-emerald-50/40"><td colSpan={8} className="px-5 pb-5"><MemberDetail member={member} scenario={scenario} /></td></tr>}
                                        </React.Fragment>;
                                    })}
                                    {visibleMembers.length === 0 && <tr><td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">Ningún socio coincide con estos filtros.</td></tr>}
                                </tbody>
                                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-bold"><tr><td className="px-5 py-4">Total del grupo</td><td /><Td strong>{fmt(scenario.totalInterest - scenario.unallocatedInterest)}</Td><td /><td /><td /><Td>{fmt(Math.round((totals.received - totals.released) * 100) / 100)}</Td><Td strong>{fmt(totals.paid)}</Td></tr></tfoot>
                            </table>
                        </div>
                        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">La variación es neta respecto de la atribución inicial; no representa una transferencia directa entre dos socios. Los totales corresponden al grupo completo, aun con filtros activos.</p>
                    </div>

                    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]"><div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-600"><h3 className="font-black text-slate-900">Cómo se decide</h3><p className="mt-2">El fondo se divide entre cuotas y agasajo según sus aportes históricos. Cada socio recibe una atribución proporcional dentro de cada origen; quien no aportó agasajo no recibe interés de esa parte.</p><p className="mt-2">Después se compara el interés de sus propios préstamos con el <strong>65 % de su interés atribuido</strong>. Si no alcanza, la regla ordinaria le asigna ese interés más un bono de {fmt(scenario.bonus)}; el remanente se divide por igual entre quienes cumplen. Los traspasos por liquidación no borran aportes históricos.</p></div><div className="rounded-2xl bg-[#142b31] p-5 text-white"><p className="text-[11px] font-black uppercase tracking-[0.16em] text-emerald-300">Conciliación</p><div className="mt-4 space-y-2 font-mono text-sm"><Line label="Fondo" value={fmt(scenario.totalInterest)} /><Line label="Repartido" value={fmt(totals.paid)} /><Line label="Sin asignar" value={fmt(scenario.unallocatedInterest)} /></div><p className={`mt-4 border-t border-white/20 pt-3 text-xs ${totals.difference === 0 ? 'text-emerald-300' : 'text-amber-300'}`}>{totals.difference === 0 ? <CheckCircle2 size={14} className="mr-1 inline" /> : <Info size={14} className="mr-1 inline" />}Diferencia: {fmt(Math.abs(totals.difference))}</p><p className="mt-3 text-xs text-slate-300">Consulta simulada. No registra pagos ni modifica capital disponible.</p></div></div>
                </>}
        {groupId && <InterestAdjustmentsModal isOpen={adjustmentsOpen} onClose={() => setAdjustmentsOpen(false)} groupId={groupId} year={year} />}
    </section>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div className="bg-[#1b373c] px-6 py-4"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">{label}</p><p className="mt-1 font-mono text-lg font-bold">{value}</p></div>; }
function Origin({ label, tone, contributed, interest, total }: { label: string; tone: 'emerald' | 'amber'; contributed: number; interest: number; total: number }) { return <div className={`rounded-xl border-l-4 p-4 ${tone === 'emerald' ? 'border-emerald-600 bg-emerald-50/70' : 'border-amber-400 bg-amber-50/70'}`}><div className="flex justify-between gap-2"><p className="text-xs font-black uppercase tracking-widest">{label}</p><span className="font-mono text-xs">{pct(total ? interest / total * 100 : 0)}</span></div><p className="mt-3 font-mono text-2xl font-bold">{fmt(interest)}</p><p className="mt-1 text-xs text-slate-600">Desde {fmt(contributed)} aportados</p></div>; }
function SortTh({ label, field, active, direction, onSort, first = false }: { label: string; field: InterestSortKey; active: InterestSortKey; direction: SortDirection; onSort: (key: InterestSortKey) => void; first?: boolean }) {
    const selected = active === field;
    return <th scope="col" aria-sort={selected ? direction === 'asc' ? 'ascending' : 'descending' : 'none'} className={`px-5 py-3 ${first ? 'text-left' : 'text-right'}`}><button onClick={() => onSort(field)} className={`inline-flex items-center gap-1 whitespace-nowrap rounded p-1 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600 ${selected ? 'text-emerald-800' : ''}`}>{label}{selected ? direction === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} /> : <ArrowUpDown size={13} />}</button></th>;
}
function Td({ children, strong = false }: { children: React.ReactNode; strong?: boolean }) { return <td className={`px-5 py-4 text-right ${strong ? 'font-mono font-bold text-emerald-800' : 'text-slate-700'}`}>{children}</td>; }
function Line({ label, value }: { label: string; value: string }) { return <div className="flex justify-between gap-4"><span className="text-slate-300">{label}</span><span>{value}</span></div>; }
function MemberDetail({ member, scenario }: { member: Member; scenario: Scenario }) {
    const variation = interestVariation(member);
    const qualifying = scenario.distribution.filter(entry => entry.reachesThreshold);
    const nonQualifyingPaid = scenario.distribution.filter(entry => !entry.reachesThreshold).reduce((sum, entry) => sum + entry.payout, 0);
    const remaining = Math.round((scenario.totalInterest - nonQualifyingPaid) * 100) / 100;
    const outcome = scenario.calculationMode !== 'standard'
        ? `Se aplicó el reparto proporcional excepcional: ${fmt(member.payout)}.`
        : member.attributedInterest === 0
            ? 'Sin aportes históricos, no participa en este reparto.'
            : member.reachesThreshold
                ? `Cumplió. Del fondo quedan ${fmt(remaining)} tras los pagos a quienes no cumplieron; se reparte entre ${qualifying.length} socios que sí cumplieron. Su resultado es ${fmt(member.payout)} (con ajuste de centavos).`
                : `No cumplió. Recibe ${fmt(member.ownInterestConsidered)} de interés de sus préstamos + ${fmt(member.bonus)} de bono = ${fmt(member.payout)}.`;
    const variationText = variation < 0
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
        <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">Cumplir da acceso al remanente equitativo, pero no garantiza un pago superior a la base atribuida. La variación no identifica una transferencia directa entre socios. Ahorro reclamable, separado: {fmt(member.ahorro)}.</p>
    </div>;
}
function StepNumber({ number }: { number: number }) { return <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#142b31] font-mono text-xs font-bold text-white">{number}</span>; }
