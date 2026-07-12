import React, { useState, useEffect } from 'react';
import { Users, CheckCircle2, AlertTriangle, ArrowLeft, ArrowRight, Award, Clock, Banknote, TrendingUp } from 'lucide-react';

interface InterestDistributionTabProps {
    groupId?: string;
}

interface DistributionMember {
    userId: string;
    fullName: string;
    interestGenerated: number;
    interestPending: number;
    ahorro: number;
    reachesThreshold: boolean;
    payout: number;
}

interface DistributionSection {
    totalInterest: number;
    baseShare: number;
    threshold: number;
    bonus: number;
    distribution: DistributionMember[];
}

interface DistributionData {
    year: number;
    totalMembers: number;
    totalInterestCollected: number;
    totalInterestPending: number;
    totalAhorro: number;
    current: DistributionSection;
    future: DistributionSection;
}

const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function InterestDistributionTab({ groupId }: InterestDistributionTabProps) {
    const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
    const [distribution, setDistribution] = useState<DistributionData | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [viewMode, setViewMode] = useState<'current' | 'future'>('current');

    useEffect(() => {
        if (!groupId) return;
        let cancelled = false;
        const fetchDistribution = async () => {
            setIsLoading(true);
            try {
                const res = await fetch(`/api/admin/charges/group/${groupId}/distribution/${selectedYear}`);
                if (!res.ok) throw new Error('Failed');
                const data = await res.json();
                if (!cancelled) setDistribution(data);
            } catch (err) {
                console.error('Failed to fetch distribution:', err);
                if (!cancelled) setDistribution(null);
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };
        fetchDistribution();
        return () => {
            cancelled = true;
        };
    }, [groupId, selectedYear]);

    const section = distribution ? distribution[viewMode] : null;
    const showPending = viewMode === 'future';
    const qualifyingCount = section?.distribution.filter((m) => m.reachesThreshold).length ?? 0;

    return (
        <div className="space-y-6 animate-in fade-in duration-500 max-w-7xl mx-auto pb-8">
            <div>
                <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                    <Award className="w-8 h-8 text-indigo-600" />
                    Distribución de Intereses
                </h2>
                <p className="text-slate-500 font-medium mt-1">Reparto anual del interés entre los socios, según Artículos 21-26.</p>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                    <button onClick={() => setSelectedYear(y => y - 1)} className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800 border border-transparent hover:border-slate-200">
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <h3 className="text-sm font-black text-slate-700 tracking-tight">{selectedYear}</h3>
                    <button onClick={() => setSelectedYear(y => y + 1)} className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800 border border-transparent hover:border-slate-200">
                        <ArrowRight className="w-4 h-4" />
                    </button>
                </div>

                {isLoading ? (
                    <div className="h-40 flex items-center justify-center">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500" />
                    </div>
                ) : !distribution || distribution.totalMembers === 0 ? (
                    <div className="h-40 flex flex-col items-center justify-center gap-2 text-center px-6">
                        <Users className="w-6 h-6 text-slate-300" />
                        <p className="text-sm font-semibold text-slate-400">No hay datos de distribución para {selectedYear}.</p>
                    </div>
                ) : (
                    <>
                        {/* Contexto global: cuánto se ha cobrado vs. cuánto falta, independiente de la vista elegida */}
                        <div className="px-6 pt-5 grid grid-cols-2 lg:grid-cols-3 gap-3">
                            <div className="bg-emerald-50/60 rounded-xl p-3 border border-emerald-100">
                                <p className="text-[9px] font-black text-emerald-600 uppercase tracking-widest mb-1">Ya Cobrado</p>
                                <p className="text-lg font-black text-emerald-700 tracking-tight">{fmt(distribution.totalInterestCollected)}</p>
                            </div>
                            <div className="bg-sky-50/60 rounded-xl p-3 border border-sky-100">
                                <p className="text-[9px] font-black text-sky-600 uppercase tracking-widest mb-1 flex items-center gap-1">
                                    <Clock className="w-2.5 h-2.5" /> Pendiente por Cobrar
                                </p>
                                <p className="text-lg font-black text-sky-700 tracking-tight">{fmt(distribution.totalInterestPending)}</p>
                            </div>
                            <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Miembros Totales</p>
                                <p className="text-lg font-black text-slate-900 tracking-tight">{distribution.totalMembers}</p>
                            </div>
                        </div>

                        {/* Toggle Actual / Proyección Final */}
                        <div className="px-6 pt-5">
                            <div className="inline-flex bg-slate-100 rounded-xl p-1 gap-1">
                                <button
                                    onClick={() => setViewMode('current')}
                                    className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-[11px] font-black uppercase tracking-widest transition-all ${viewMode === 'current' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                                >
                                    <Banknote className="w-3.5 h-3.5" /> Actual
                                </button>
                                <button
                                    onClick={() => setViewMode('future')}
                                    className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-[11px] font-black uppercase tracking-widest transition-all ${viewMode === 'future' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                                >
                                    <TrendingUp className="w-3.5 h-3.5" /> Proyección Final
                                </button>
                            </div>
                            <p className="text-[11px] font-medium text-slate-400 mt-2">
                                {viewMode === 'current'
                                    ? 'Reparto real con el interés ya cobrado este año -- lo que el reglamento manda repartir hoy.'
                                    : 'Simulación de cómo quedaría el reparto si los préstamos activos terminan de pagarse. Informativo, no es dinero real todavía.'}
                            </p>
                        </div>

                        {section && (
                            <>
                                <div className="px-6 py-5 border-b border-slate-100">
                                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                                        <div className="bg-white rounded-xl p-3 border border-slate-100 shadow-sm">
                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Total Intereses</p>
                                            <p className="text-lg font-black text-slate-900 tracking-tight">{fmt(section.totalInterest)}</p>
                                        </div>
                                        <div className="bg-white rounded-xl p-3 border border-slate-100 shadow-sm">
                                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Aporte Base</p>
                                            <p className="text-lg font-black text-emerald-600 tracking-tight">{fmt(section.baseShare)}</p>
                                        </div>
                                        <div className="bg-white rounded-xl p-3 border border-amber-100 shadow-sm">
                                            <p className="text-[9px] font-black text-amber-500 uppercase tracking-widest mb-1">Umbral 65%</p>
                                            <p className="text-lg font-black text-amber-600 tracking-tight">{fmt(section.threshold)}</p>
                                        </div>
                                        <div className="bg-white rounded-xl p-3 border border-violet-100 shadow-sm">
                                            <p className="text-[9px] font-black text-violet-500 uppercase tracking-widest mb-1">Bono 10% Art. 23</p>
                                            <p className="text-lg font-black text-violet-600 tracking-tight">{fmt(section.bonus)}</p>
                                        </div>
                                    </div>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left">
                                        <thead>
                                            <tr className="border-b border-slate-100 bg-slate-50/30">
                                                <th className="py-3 px-6 text-[10px] font-black uppercase tracking-widest text-slate-400">#</th>
                                                <th className="py-3 px-4 text-[10px] font-black uppercase tracking-widest text-slate-400">Socio</th>
                                                <th className="py-3 px-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">
                                                    {showPending ? 'Interés Final Teórico' : 'Interés Generado'}
                                                </th>
                                                <th className="py-3 px-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">Ahorro</th>
                                                <th className="py-3 px-4 text-center text-[10px] font-black uppercase tracking-widest text-slate-400">Calificación</th>
                                                <th className="py-3 px-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">Cálculo Detallado</th>
                                                <th className="py-3 px-6 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">Total Recibir</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-50">
                                            {section.distribution.map((m, i) => {
                                                const redistAmount = m.reachesThreshold ? m.payout - section.baseShare : 0;
                                                const qualifyingAmount = showPending ? m.interestGenerated + m.interestPending : m.interestGenerated;
                                                const totalToReceive = m.payout + m.ahorro;
                                                return (
                                                    <tr key={m.userId} className={`hover:bg-slate-50/50 transition-colors ${m.reachesThreshold ? '' : 'bg-amber-50/10'}`}>
                                                        <td className="py-3.5 px-6">
                                                            <span className="text-[11px] font-bold text-slate-400">{String(i + 1).padStart(2, '0')}</span>
                                                        </td>
                                                        <td className="py-3.5 px-4">
                                                            <span className="text-sm font-black text-slate-900 tracking-tight uppercase">{m.fullName}</span>
                                                        </td>
                                                        <td className="py-3.5 px-4 text-right">
                                                            <span className={`text-sm font-black ${qualifyingAmount > 0 ? (showPending ? 'text-sky-600' : 'text-indigo-600') : 'text-slate-300'}`}>
                                                                {fmt(qualifyingAmount)}
                                                            </span>
                                                        </td>
                                                        <td className="py-3.5 px-4 text-right">
                                                            <span className="text-sm font-black text-teal-600">{fmt(m.ahorro)}</span>
                                                        </td>
                                                        <td className="py-3.5 px-4 text-center">
                                                            {m.reachesThreshold ? (
                                                                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-600 rounded-full border border-emerald-100">
                                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                                    <span className="text-[10px] font-black uppercase tracking-wider">Cumple 65%</span>
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-600 rounded-full border border-amber-100">
                                                                    <AlertTriangle className="w-3.5 h-3.5" />
                                                                    <span className="text-[10px] font-black uppercase tracking-wider">Inferior 65%</span>
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="py-3.5 px-4 text-right">
                                                            {m.reachesThreshold ? (
                                                                <div className="flex flex-col items-end">
                                                                    <span className="text-[11px] font-bold text-slate-600">{fmt(section.baseShare)} <span className="text-[9px] text-slate-400 font-black uppercase">Base</span></span>
                                                                    {redistAmount > 0 && <span className="text-[10px] font-bold text-indigo-500">+ {fmt(redistAmount)} <span className="text-[9px] font-black uppercase">Redist. Equitativa</span></span>}
                                                                </div>
                                                            ) : (
                                                                <div className="flex flex-col items-end">
                                                                    <span className="text-[11px] font-bold text-slate-600">{fmt(qualifyingAmount)} <span className="text-[9px] text-slate-400 font-black uppercase">{showPending ? 'Teórico' : 'Gen.'}</span></span>
                                                                    <span className="text-[10px] font-bold text-violet-500">+ {fmt(section.bonus)} <span className="text-[9px] font-black uppercase tracking-tighter">Bono 10%</span></span>
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="py-3.5 px-6 text-right">
                                                            <div className="flex flex-col items-end">
                                                                <span className={`text-base font-black tracking-tight ${m.reachesThreshold ? 'text-emerald-600' : 'text-amber-600'}`}>
                                                                    {fmt(totalToReceive)}
                                                                </span>
                                                                <span className="text-[9px] font-bold text-slate-400">
                                                                    {fmt(m.payout)} interés + {fmt(m.ahorro)} ahorro
                                                                </span>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                        <tfoot>
                                            <tr className="border-t-2 border-slate-200 bg-slate-50/70">
                                                <td className="py-3.5 px-6" colSpan={2}>
                                                    <span className="text-[11px] font-black uppercase tracking-widest text-slate-500">Total todos los socios</span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    <span className="text-sm font-black text-slate-800">
                                                        {fmt(section.distribution.reduce((s, m) => s + (showPending ? m.interestGenerated + m.interestPending : m.interestGenerated), 0))}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    <span className="text-sm font-black text-teal-700">
                                                        {fmt(section.distribution.reduce((s, m) => s + m.ahorro, 0))}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4"></td>
                                                <td className="py-3.5 px-4"></td>
                                                <td className="py-3.5 px-6 text-right">
                                                    <span className="text-base font-black tracking-tight text-slate-900">
                                                        {fmt(section.distribution.reduce((s, m) => s + m.payout + m.ahorro, 0))}
                                                    </span>
                                                </td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                                <div className="px-6 py-4 bg-slate-50/50 border-t border-slate-100 flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className="flex h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"></span>
                                        <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                                            {qualifyingCount} miembros participan en la redistribución EQUITATIVAMENTE
                                        </span>
                                    </div>
                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest italic">
                                        * Payout igualitario para quienes superan el umbral (Base + Excedentes / N)
                                    </span>
                                </div>
                            </>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
