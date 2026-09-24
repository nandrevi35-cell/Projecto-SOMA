import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Award, Banknote, CheckCircle2, ChevronDown, ChevronUp, CircleHelp, Clock3, Landmark, Settings2, TrendingUp, Users } from 'lucide-react';
import InterestAdjustmentsModal from './InterestAdjustmentsModal';

interface InterestDistributionTabProps { groupId?: string; }
interface DistributionMember { userId: string; fullName: string; interestGenerated: number; interestPending: number; ahorro: number; reachesThreshold: boolean; payout: number; }
interface DistributionSection { totalInterest: number; baseShare: number; threshold: number; bonus: number; distribution: DistributionMember[]; }
interface DistributionData { year: number; totalMembers: number; totalInterestCollected: number; totalInterestPending: number; totalAhorro: number; simulation?: { collected: number; planned: number }; asOf?: string; current: DistributionSection; future: DistributionSection; }

const fmt = (value: number) => `$${value.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shortDate = (value?: string) => value ? new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Guayaquil' }).format(new Date(value)) : 'hoy';

export default function InterestDistributionTab({ groupId }: InterestDistributionTabProps) {
    const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
    const [distribution, setDistribution] = useState<DistributionData | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [viewMode, setViewMode] = useState<'current' | 'future'>('current');
    const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
    const [showAdjustments, setShowAdjustments] = useState(false);
    const [refreshKey, setRefreshKey] = useState(0);

    useEffect(() => {
        if (!groupId) return;
        let cancelled = false;
        const load = async () => {
            setIsLoading(true); setExpandedMemberId(null);
            try {
                const res = await fetch(`/api/admin/charges/group/${groupId}/distribution/${selectedYear}`);
                if (!res.ok) throw new Error('Failed');
                const data = await res.json();
                if (!cancelled) setDistribution(data);
            } catch (error) {
                console.error('Failed to fetch distribution:', error);
                if (!cancelled) setDistribution(null);
            } finally { if (!cancelled) setIsLoading(false); }
        };
        load();
        return () => { cancelled = true; };
    }, [groupId, selectedYear, refreshKey]);

    // Keep this report in sync when its sibling Summary card records a simulation.
    useEffect(() => {
        const handleInterestSimulationChange = (event: Event) => {
            const detail = (event as CustomEvent<{ groupId: string; year: number }>).detail;
            if (detail?.groupId === groupId && detail.year === selectedYear) {
                setRefreshKey(key => key + 1);
            }
        };
        window.addEventListener('interest-simulation-adjustments-changed', handleInterestSimulationChange);
        return () => window.removeEventListener('interest-simulation-adjustments-changed', handleInterestSimulationChange);
    }, [groupId, selectedYear]);

    const section = distribution?.[viewMode] ?? null;
    const summary = useMemo(() => {
        if (!section) return null;
        const qualifying = section.distribution.filter(member => member.reachesThreshold);
        const nonQualifying = section.distribution.filter(member => !member.reachesThreshold);
        const distributedInterest = section.distribution.reduce((sum, member) => sum + member.payout, 0);
        const totalSavings = section.distribution.reduce((sum, member) => sum + member.ahorro, 0);
        return { qualifying, nonQualifying, distributedInterest, totalSavings, difference: Math.round((section.totalInterest - distributedInterest) * 100) / 100 };
    }, [section]);

    const isProjection = viewMode === 'future';
    const scenarioDescription = isProjection
        ? 'Incluye lo cobrado, el interés pendiente activo y los ajustes de simulación. No es dinero disponible.'
        : 'Considera el interés cobrado del año y sus ajustes de simulación, sin mover efectivo.';

    return <section className="space-y-6 animate-in fade-in duration-500 max-w-7xl mx-auto pb-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-50 text-violet-600"><Award className="h-6 w-6" /></span>
                <div><h2 className="text-3xl font-black tracking-tighter text-slate-800">Distribución de intereses</h2><p className="mt-1 text-sm font-medium text-slate-500">Consulta cómo se compone el cálculo anual de cada socio.</p></div>
            </div>
            <div className="flex items-center self-start rounded-2xl border border-slate-200 bg-white p-1 shadow-sm sm:self-auto">
                <button aria-label="Año anterior" onClick={() => setSelectedYear(year => year - 1)} className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /></button>
                <span className="min-w-20 text-center text-sm font-black text-slate-800">{selectedYear}</span>
                <button aria-label="Año siguiente" onClick={() => setSelectedYear(year => year + 1)} className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"><ArrowRight className="h-4 w-4" /></button>
            </div>
        </header>

        {isLoading ? <div className="flex h-72 items-center justify-center rounded-3xl border border-slate-200 bg-white"><div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-100 border-b-violet-600" /></div>
            : !distribution || distribution.totalMembers === 0 || !section || !summary ? <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-3xl border border-slate-200 bg-white px-6 text-center"><Users className="h-7 w-7 text-slate-300" /><p className="text-sm font-semibold text-slate-400">No hay datos de distribución para {selectedYear}.</p></div>
            : <>
                <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                    <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-4 sm:px-6"><div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div><p className="text-xs font-black uppercase tracking-widest text-slate-500">Escenario del cálculo</p><p className="mt-1 text-sm text-slate-500">{scenarioDescription}</p></div><div className="inline-flex rounded-xl bg-slate-200/70 p-1"><button onClick={() => setViewMode('current')} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-black transition ${!isProjection ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}><Banknote className="h-4 w-4" />Con lo cobrado</button><button onClick={() => setViewMode('future')} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-black transition ${isProjection ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}><TrendingUp className="h-4 w-4" />Proyección</button></div></div></div>
                    <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3 sm:px-6">
                        <Metric label={`Interés ya cobrado en ${selectedYear}`} value={fmt(distribution.totalInterestCollected)} description="Incluye ajustes de simulación; no mueve efectivo." tone="emerald" />
                        <Metric label="Interés pendiente" value={fmt(distribution.totalInterestPending)} description="Incluye ajustes de proyección; no mueve efectivo." tone="sky" icon={<Clock3 className="h-3 w-3" />} />
                        <Metric label="Socios en cálculo" value={`${distribution.totalMembers}`} description="La misma base de participantes del reglamento." tone="slate" icon={<Users className="h-3 w-3" />} />
                    </div>
                </div>

                <button onClick={() => setShowAdjustments(true)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-black text-amber-700 transition hover:bg-amber-100"><Settings2 className="h-4 w-4" />Ajustar simulación de intereses</button>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Metric label="Fondo de intereses" value={fmt(section.totalInterest)} description={isProjection ? 'Cobrado + pendiente + simulación' : 'Cobrado + simulación del año'} tone="violet" />
                    <Metric label="Participan en reparto" value={`${summary.qualifying.length} socios`} description={`Alcanzan al menos ${fmt(section.threshold)}`} tone="emerald" />
                    <Metric label="No alcanzan el mínimo" value={`${summary.nonQualifying.length} socios`} description={`Reciben interés + bono de ${fmt(section.bonus)}`} tone="amber" />
                    <Metric label="Ahorro acumulado" value={fmt(summary.totalSavings)} description="Se muestra separado del interés distribuido." tone="slate" />
                </div>

                <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between"><div><h3 className="text-lg font-black tracking-tight text-slate-800">Resultado por socio</h3><p className="mt-1 text-sm text-slate-500">El ahorro es una referencia; el reparto de intereses se muestra separado.</p></div><span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-bold text-slate-500"><CircleHelp className="h-3.5 w-3.5" />Selecciona un socio para ver el cálculo</span></div>
                    <div className="overflow-x-auto"><table className="min-w-[930px] w-full text-left"><thead className="bg-slate-50/80"><tr className="border-b border-slate-100"><Head>Socio</Head><Head align="right">Interés considerado</Head><Head align="center">Regla aplicada</Head><Head align="right">Interés asignado</Head><Head align="right">Ahorro acumulado</Head><Head align="right">Total calculado</Head></tr></thead><tbody className="divide-y divide-slate-100">
                        {section.distribution.map(member => {
                            const considered = member.interestGenerated + (isProjection ? member.interestPending : 0);
                            const isOpen = expandedMemberId === member.userId;
                            return <React.Fragment key={member.userId}><tr className={`cursor-pointer transition hover:bg-slate-50/70 ${isOpen ? 'bg-violet-50/30' : ''}`} onClick={() => setExpandedMemberId(isOpen ? null : member.userId)}><td className="px-6 py-4"><div className="flex items-center gap-3"><span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-black ${member.reachesThreshold ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{member.fullName.slice(0, 1)}</span><div><p className="text-sm font-black text-slate-800">{member.fullName}</p><p className="mt-0.5 text-[11px] font-medium text-slate-400">{isOpen ? 'Ocultar detalle' : 'Ver cómo se calculó'}</p></div>{isOpen ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}</div></td><Cell>{fmt(considered)}</Cell><td className="px-4 py-4 text-center"><span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black ${member.reachesThreshold ? 'border-emerald-100 bg-emerald-50 text-emerald-700' : 'border-amber-100 bg-amber-50 text-amber-700'}`}>{member.reachesThreshold ? 'Participa en reparto' : 'Interés + bono'}</span></td><Cell className="text-violet-700 text-base">{fmt(member.payout)}</Cell><Cell className="text-teal-700">{fmt(member.ahorro)}</Cell><Cell className="text-slate-800 text-base">{fmt(member.payout + member.ahorro)}</Cell></tr>
                                {isOpen && <tr className="bg-violet-50/30"><td colSpan={6} className="px-6 pb-5 pt-1"><MemberCalculation member={member} consideredInterest={considered} section={section} qualifyingCount={summary.qualifying.length} isProjection={isProjection} /></td></tr>}
                            </React.Fragment>;
                        })}
                    </tbody><tfoot className="border-t-2 border-slate-200 bg-slate-50/80"><tr><td className="px-6 py-4 text-xs font-black uppercase tracking-widest text-slate-500" colSpan={3}>Totales de consulta</td><Cell className="text-violet-700 text-base">{fmt(summary.distributedInterest)}</Cell><Cell className="text-teal-700 text-base">{fmt(summary.totalSavings)}</Cell><Cell className="text-slate-800 text-lg">{fmt(summary.distributedInterest + summary.totalSavings)}</Cell></tr></tfoot></table></div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.1fr_1.9fr]"><aside className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2 text-slate-800"><Landmark className="h-5 w-5 text-violet-600" /><h3 className="font-black">Cómo se aplica la regla</h3></div><ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600"><li><span className="mr-2 font-black text-violet-600">1.</span>El fondo se forma con {isProjection ? 'lo cobrado, lo pendiente y ajustes de simulación' : 'lo cobrado y ajustes de simulación del año'}.</li><li><span className="mr-2 font-black text-violet-600">2.</span>El mínimo para participar en reparto equitativo es {fmt(section.threshold)}.</li><li><span className="mr-2 font-black text-violet-600">3.</span>Quien no alcanza el mínimo recibe su interés considerado más un bono de {fmt(section.bonus)}.</li></ol></aside><aside className="rounded-3xl border border-slate-200 bg-slate-900 p-5 text-white shadow-sm"><p className="text-[10px] font-black uppercase tracking-widest text-violet-300">Comprobación del cálculo</p><div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3"><Conciliation label="Fondo considerado" value={fmt(section.totalInterest)} /><Conciliation label="Intereses asignados" value={fmt(summary.distributedInterest)} /><Conciliation label={Math.abs(summary.difference) < 0.01 ? 'Fondo conciliado' : 'Diferencia pendiente'} value={fmt(Math.abs(summary.difference))} highlight={Math.abs(summary.difference) < 0.01} /></div><p className="mt-4 border-t border-white/10 pt-4 text-xs leading-relaxed text-slate-300">Este reporte es una simulación: no registra pagos ni cambia el capital disponible. Consulta actualizada: {shortDate(distribution.asOf)}.</p></aside></div>
            </>}
        {groupId && <InterestAdjustmentsModal isOpen={showAdjustments} onClose={() => setShowAdjustments(false)} groupId={groupId} year={selectedYear} />}
    </section>;
}

function Metric({ label, value, description, tone, icon }: { label: string; value: string; description: string; tone: 'emerald' | 'sky' | 'slate' | 'violet' | 'amber'; icon?: React.ReactNode }) {
    const styles = { emerald: 'border-emerald-100 bg-emerald-50/70 text-emerald-700', sky: 'border-sky-100 bg-sky-50/70 text-sky-700', slate: 'border-slate-200 bg-slate-50 text-slate-700', violet: 'border-violet-100 bg-violet-50/70 text-violet-700', amber: 'border-amber-100 bg-amber-50/70 text-amber-700' }[tone];
    return <div className={`rounded-2xl border p-4 ${styles}`}><p className="flex items-center gap-1 text-[10px] font-black uppercase tracking-widest">{icon}{label}</p><p className="mt-1 text-xl font-black tracking-tight">{value}</p><p className="mt-1 text-xs font-medium text-slate-500">{description}</p></div>;
}
function Head({ children, align = 'left' }: { children: React.ReactNode; align?: 'left' | 'right' | 'center' }) {
    const alignment = { left: 'text-left', right: 'text-right', center: 'text-center' }[align];
    return <th className={`px-4 py-3 ${alignment} text-[10px] font-black uppercase tracking-widest text-slate-400 first:px-6 last:px-6`}>{children}</th>;
}
function Cell({ children, className = '' }: { children: React.ReactNode; className?: string }) {
    return <td className={`px-4 py-4 text-right text-sm font-bold text-slate-700 ${className}`}>{children}</td>;
}
function Conciliation({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) { return <div><p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</p><p className={`mt-1 text-lg font-black ${highlight ? 'text-emerald-300' : 'text-white'}`}>{highlight && <CheckCircle2 className="mr-1 inline h-4 w-4" />}{value}</p></div>; }
function MemberCalculation({ member, consideredInterest, section, qualifyingCount, isProjection }: { member: DistributionMember; consideredInterest: number; section: DistributionSection; qualifyingCount: number; isProjection: boolean }) {
    const message = member.reachesThreshold ? <>Sus intereses considerados suman <strong>{fmt(consideredInterest)}</strong>, por encima del mínimo de <strong>{fmt(section.threshold)}</strong>. Participa junto con {qualifyingCount} socio{qualifyingCount === 1 ? '' : 's'} en el fondo restante y su asignación calculada es <strong className="text-violet-700">{fmt(member.payout)}</strong>.</> : <>Sus intereses considerados suman <strong>{fmt(consideredInterest)}</strong>, por debajo del mínimo de <strong>{fmt(section.threshold)}</strong>. Recibe <strong>{fmt(consideredInterest)}</strong> de interés más <strong>{fmt(section.bonus)}</strong> de bono: <strong className="text-violet-700">{fmt(member.payout)}</strong>.</>;
    return <div className="rounded-2xl border border-violet-100 bg-white p-4 shadow-sm"><p className="text-[10px] font-black uppercase tracking-widest text-violet-600">Detalle de {member.fullName}</p><p className="mt-2 text-sm leading-relaxed text-slate-600">{message}</p><p className="mt-3 text-xs text-slate-400">Escenario: {isProjection ? 'proyección con cartera activa' : 'interés ya cobrado'} · Ahorro acumulado: {fmt(member.ahorro)}.</p></div>;
}
