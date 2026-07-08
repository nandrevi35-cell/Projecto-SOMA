import React, { useState, useEffect } from 'react';
import { Wallet, TrendingUp, Landmark, DollarSign, Gift, Briefcase, Percent, AlertTriangle, Banknote, ArrowLeft, ArrowRight, Calendar, Target, CheckCircle2, Users, Award, Plus } from 'lucide-react';
import LiquidityDetailModal from './LiquidityDetailModal';

interface GeneralSummaryTabProps {
    groupId?: string;
}

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// Sinónimos con los que puede venir cada `type` de charge desde el backend (histórico de datos
// con distintas convenciones de nombres). Única fuente para todos los agregadores del panel.
const CHARGE_TYPE_ALIASES = {
    cuota: ['fee', 'Cuota'],
    agasajo: ['agasajo', 'Agasajo'],
    adminFee: ['adminFee', 'admin_fee'],
    loanCapital: ['loan_capital'],
    loanInterest: ['loan_interest'],
} as const;

interface MonthlyMetrics {
    projected: { type: string; total_projected: string }[];
    collected: { type: string; total_collected: string; total_fines: string }[];
    global: {
        availableLiquidity: number;
        totalCollectedAllTime: number;
        totalDisbursedAllTime: number;
        monthlyDisbursed: number;
        remainingBalance: number;
        monthlyLiquidityNet: number;
    };
    yearlyBreakdown: { type: string; total: string; total_fines: string }[];
    yearlyBilled: { type: string; total_billed: string }[];
}

export default function GeneralSummaryTab({ groupId }: GeneralSummaryTabProps) {
    const [selectedDate, setSelectedDate] = useState(() => new Date());
    const [metrics, setMetrics] = useState<MonthlyMetrics | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [distribution, setDistribution] = useState<any>(null);
    const [carryoverPrevMonth, setCarryoverPrevMonth] = useState<number | null>(null);
    const [showLiquidityModal, setShowLiquidityModal] = useState(false);
    const [metricsRefreshKey, setMetricsRefreshKey] = useState(0);

    const navigateMonth = (dir: 'prev' | 'next') => {
        setSelectedDate(prev => {
            const d = new Date(prev);
            d.setMonth(d.getMonth() + (dir === 'prev' ? -1 : 1));
            return d;
        });
    };

    const monthString = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}`;
    const monthLabel = `${MONTH_NAMES[selectedDate.getMonth()]} De ${selectedDate.getFullYear()}`;

    useEffect(() => {
        if (!groupId) return;
        const fetchMetrics = async () => {
            setIsLoading(true);
            try {
                const res = await fetch(`/api/admin/charges/group/${groupId}/metrics/${monthString}`);
                if (!res.ok) throw new Error('Failed to fetch metrics');
                const data: MonthlyMetrics = await res.json();
                setMetrics(data);
            } catch (err) {
                console.error('Failed to fetch collections:', err);
            } finally {
                setIsLoading(false);
            }
        };
        fetchMetrics();
    }, [groupId, monthString, metricsRefreshKey]);

    const computeMonthlyNet = (data: MonthlyMetrics) => {
        const collectedPaid = (types: readonly string[]) =>
            types.reduce((acc, t) => acc + Number(data.collected.find(r => r.type === t)?.total_collected || 0), 0);

        const totalFinesLocal = (data.collected || []).reduce((acc, r) => acc + Number(r.total_fines || 0), 0);
        const adminCollected = collectedPaid(CHARGE_TYPE_ALIASES.adminFee);
        const totalCollectedLocal =
            collectedPaid(CHARGE_TYPE_ALIASES.cuota) +
            collectedPaid(CHARGE_TYPE_ALIASES.agasajo) +
            collectedPaid(CHARGE_TYPE_ALIASES.loanCapital) +
            collectedPaid(CHARGE_TYPE_ALIASES.loanInterest) +
            adminCollected +
            totalFinesLocal;

        const disbursed = data.global?.monthlyDisbursed || 0;
        const liquidityNet = data.global?.monthlyLiquidityNet || 0;
        return totalCollectedLocal - adminCollected - disbursed + liquidityNet;
    };

    // Arrastre: suma neta desde Enero hasta el mes anterior (mismo año)
    useEffect(() => {
        if (!groupId) return;
        let cancelled = false;
        const year = selectedDate.getFullYear();
        const currentMonthIdx = selectedDate.getMonth(); // 0-based

        const fetchCarryover = async () => {
            setCarryoverPrevMonth(null);
            try {
                const months = Array.from({ length: currentMonthIdx }, (_, m) => `${year}-${String(m + 1).padStart(2, '0')}`);
                const results = await Promise.all(months.map(async (ms) => {
                    const res = await fetch(`/api/admin/charges/group/${groupId}/metrics/${ms}`);
                    if (!res.ok) throw new Error('Failed to fetch carryover metrics');
                    const data: MonthlyMetrics = await res.json();
                    return computeMonthlyNet(data);
                }));
                const carry = results.reduce((acc, n) => acc + n, 0);
                if (!cancelled) setCarryoverPrevMonth(carry);
            } catch (err) {
                console.error('Failed to fetch carryover:', err);
                if (!cancelled) setCarryoverPrevMonth(0);
            }
        };

        fetchCarryover();
        return () => {
            cancelled = true;
        };
    }, [groupId, selectedDate.getFullYear(), selectedDate.getMonth()]);

    // Fetch distribution data for the year
    useEffect(() => {
        if (!groupId) return;
        const fetchDistribution = async () => {
            try {
                const res = await fetch(`/api/admin/charges/group/${groupId}/distribution/${selectedDate.getFullYear()}`);
                if (!res.ok) throw new Error('Failed');
                const data = await res.json();
                setDistribution(data);
            } catch (err) {
                console.error('Failed to fetch distribution:', err);
            }
        };
        fetchDistribution();
    }, [groupId, selectedDate.getFullYear()]);

    const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const getProjected = (typeOptions: readonly string[]) => {
        if (!metrics) return 0;
        return typeOptions.reduce((acc, t) => {
            const row = metrics.projected.find(r => r.type === t);
            return acc + Number(row?.total_projected || 0);
        }, 0);
    };

    const getCollected = (typeOptions: readonly string[]) => {
        if (!metrics) return { paid: 0, fines: 0 };
        return typeOptions.reduce((acc, t) => {
            const row = metrics.collected.find(r => r.type === t);
            return {
                paid: acc.paid + Number(row?.total_collected || 0),
                fines: acc.fines + Number(row?.total_fines || 0)
            };
        }, { paid: 0, fines: 0 });
    };

    const cuotas = { proj: getProjected(CHARGE_TYPE_ALIASES.cuota), coll: getCollected(CHARGE_TYPE_ALIASES.cuota).paid };
    const agasajos = { proj: getProjected(CHARGE_TYPE_ALIASES.agasajo), coll: getCollected(CHARGE_TYPE_ALIASES.agasajo).paid };
    const capital = { proj: getProjected(CHARGE_TYPE_ALIASES.loanCapital), coll: getCollected(CHARGE_TYPE_ALIASES.loanCapital).paid };
    const interes = { proj: getProjected(CHARGE_TYPE_ALIASES.loanInterest), coll: getCollected(CHARGE_TYPE_ALIASES.loanInterest).paid };
    const gestion = { proj: getProjected(CHARGE_TYPE_ALIASES.adminFee), coll: getCollected(CHARGE_TYPE_ALIASES.adminFee).paid };

    const totalFines = (metrics?.collected || []).reduce((acc, r) => acc + Number(r.total_fines || 0), 0);
    const monthlyDisbursed = metrics?.global.monthlyDisbursed || 0;
    const remainingBalance = metrics?.global.remainingBalance || 0;
    const monthlyLiquidityNet = metrics?.global.monthlyLiquidityNet || 0;

    const totalProjectedMonth = cuotas.proj + agasajos.proj + capital.proj + interes.proj + gestion.proj;
    const totalCollectedMonth = cuotas.coll + agasajos.coll + capital.coll + interes.coll + gestion.coll + totalFines;
    const pctOverall = totalProjectedMonth > 0 ? Math.min((totalCollectedMonth / totalProjectedMonth) * 100, 100) : 0;
    const netChangeThisMonth = totalCollectedMonth - gestion.coll - monthlyDisbursed + monthlyLiquidityNet;
    const availableCapital = (carryoverPrevMonth ?? 0) + netChangeThisMonth;

    const CompactMetric = ({ icon: Icon, label, proj, coll, color, paidOff, paidOffAmount }: {
        icon: any; label: string; proj: number; coll: number;
        color: { bg: string; text: string; bar: string };
        paidOff?: boolean; paidOffAmount?: number;
    }) => {
        const pct = proj > 0 ? (coll / proj) * 100 : 0;
        const bounded = Math.min(pct, 100);
        if (paidOff) {
            return (
                <div className="bg-emerald-50/60 rounded-2xl border border-emerald-100 p-4">
                    <div className="flex items-center gap-2.5 mb-3">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${color.bg}`}>
                            <Icon className={`w-4 h-4 ${color.text}`} />
                        </div>
                        <span className="text-[11px] font-black uppercase tracking-widest text-slate-500 leading-tight">{label}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mb-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="text-sm font-black text-emerald-700 tracking-tight">Pagado a totalidad</span>
                    </div>
                    <p className="text-[10px] font-semibold text-slate-400">Fondo completado: {fmt(paidOffAmount ?? coll)}</p>
                </div>
            );
        }
        return (
            <div className="bg-white rounded-2xl border border-slate-100 p-4 hover:shadow-md transition-all">
                <div className="flex items-center gap-2.5 mb-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${color.bg}`}>
                        <Icon className={`w-4 h-4 ${color.text}`} />
                    </div>
                    <span className="text-[11px] font-black uppercase tracking-widest text-slate-500 leading-tight">{label}</span>
                </div>
                <div className="flex items-baseline justify-between mb-2">
                    <span className="text-xl font-black text-slate-800 tracking-tight">{fmt(coll)}</span>
                    <span className={`text-[10px] font-bold ${pct >= 100 ? 'text-emerald-600' : 'text-amber-600'}`}>{pct.toFixed(0)}%</span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-1.5">
                    <div className={`h-full rounded-full transition-all duration-1000 ${pct >= 100 ? 'bg-emerald-500' : color.bar}`} style={{ width: `${Math.max(bounded, 2)}%` }} />
                </div>
                <p className="text-[10px] font-semibold text-slate-400">Esperado: {fmt(proj)}</p>
            </div>
        );
    };

    // Yearly helpers
    const getYearlyCollected = (types: readonly string[]) => {
        if (!metrics?.yearlyBreakdown) return 0;
        return types.reduce((acc, t) => {
            const row = metrics.yearlyBreakdown.find(r => r.type === t);
            return acc + Number(row?.total || 0);
        }, 0);
    };
    const getYearlyBilled = (types: readonly string[]) => {
        if (!metrics?.yearlyBilled) return 0;
        return types.reduce((acc, t) => {
            const row = metrics.yearlyBilled.find(r => r.type === t);
            return acc + Number(row?.total_billed || 0);
        }, 0);
    };
    const getYearlyFinesTotal = () => {
        if (!metrics?.yearlyBreakdown) return 0;
        return metrics.yearlyBreakdown.reduce((acc, r) => acc + Number(r.total_fines || 0), 0);
    };

    // Agasajo se factura como un fondo con meta fija por socio, no una cuota recurrente
    // indefinida: una vez que no queda saldo pendiente (proj === 0) y el grupo sí llegó a
    // facturar agasajo en algún momento del año (billed > 0), el fondo quedó completo.
    const agasajoYearBilled = getYearlyBilled(CHARGE_TYPE_ALIASES.agasajo);
    const agasajoFullyPaid = agasajos.proj === 0 && agasajoYearBilled > 0;

    return (
        <div className="space-y-6 animate-in fade-in duration-500 max-w-7xl mx-auto pb-8">
            <div>
                <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                    <TrendingUp className="w-8 h-8 text-emerald-600" />
                    Resumen Financiero
                </h2>
                <p className="text-slate-500 font-medium mt-1">Métricas avanzadas, liquidez global y rendimiento proyectado mensual.</p>
            </div>

            {/* SECTION 1: Global Status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div
                    onClick={() => setShowLiquidityModal(true)}
                    className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-2xl p-5 relative overflow-hidden shadow-xl shadow-slate-900/10 text-left transition-all hover:scale-[1.01] active:scale-95 group/card cursor-pointer select-none"
                >
                    <div className="absolute -right-6 -top-6 w-28 h-28 bg-emerald-500/20 blur-3xl rounded-full mix-blend-screen pointer-events-none group-hover/card:bg-emerald-500/30 transition-all" />
                    <div className="relative z-10">
                        <div className="flex items-center justify-between mb-2">
                            <span className="bg-emerald-500 text-white text-[10px] font-black px-2 py-0.5 rounded-md tracking-widest uppercase">
                                Capital Disponible
                            </span>
                            <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center group-hover/card:bg-emerald-500 group-hover/card:text-white transition-all">
                                <Plus className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-3xl font-black text-white mt-2 tracking-tighter">
                            {(isLoading || carryoverPrevMonth === null) ? '...' : fmt(availableCapital)}
                        </p>
                        <p className="text-[10px] font-medium text-slate-400 mt-1">
                            Arrastre: {(carryoverPrevMonth === null) ? '...' : fmt(carryoverPrevMonth)} + (Ingresos {MONTH_NAMES[selectedDate.getMonth()]} − Admin − Préstamos − Movimientos del mes)
                        </p>
                        <div className="mt-3 flex items-center gap-1.5 opacity-0 group-hover/card:opacity-100 transition-opacity">
                            <span className="text-[9px] font-black text-emerald-400 uppercase tracking-widest">Ver detalle y ajustes</span>
                            <ArrowRight className="w-3 h-3 text-emerald-400" />
                        </div>
                    </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                    <p className="text-rose-600 text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
                        <ArrowRight className="w-3.5 h-3.5" /> Prestado en {MONTH_NAMES[selectedDate.getMonth()]}
                    </p>
                    <p className="text-3xl font-black text-slate-800 mt-2 tracking-tighter">{isLoading ? '...' : fmt(monthlyDisbursed)}</p>
                    <p className="text-[10px] font-medium text-slate-500 mt-1">Capital entregado en préstamos este mes.</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                    <p className="text-sky-600 text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
                        <Landmark className="w-3.5 h-3.5" /> Saldo Pendiente Préstamos
                    </p>
                    <p className="text-3xl font-black text-slate-800 mt-2 tracking-tighter">{isLoading ? '...' : fmt(remainingBalance)}</p>
                    <p className="text-[10px] font-medium text-slate-500 mt-1">Capital que falta por recuperar en préstamos activos.</p>
                </div>
            </div>

            {/* SECTION 2: Monthly Performance */}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                    <button onClick={() => navigateMonth('prev')} className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800 border border-transparent hover:border-slate-200">
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="flex items-center gap-3">
                        <Calendar className="w-4 h-4 text-emerald-600" />
                        <h3 className="text-sm font-black text-slate-700 tracking-tight">{monthLabel}</h3>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">|</span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Proyectado vs Real</span>
                    </div>
                    <button onClick={() => navigateMonth('next')} className="p-2 hover:bg-white hover:shadow-sm rounded-xl transition-all text-slate-500 hover:text-slate-800 border border-transparent hover:border-slate-200">
                        <ArrowRight className="w-4 h-4" />
                    </button>
                </div>
                {isLoading ? (
                    <div className="h-40 flex items-center justify-center">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500" />
                    </div>
                ) : (
                    <div className="p-5">
                        <div className="flex items-center gap-6 mb-5">
                            <div className="flex items-center gap-2">
                                <Target className="w-4 h-4 text-slate-400" />
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Planificado</span>
                                <span className="text-lg font-black text-slate-600 tracking-tighter ml-1">{fmt(totalProjectedMonth)}</span>
                            </div>
                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div className={`h-full rounded-full transition-all duration-1000 ${pctOverall >= 100 ? 'bg-emerald-500' : 'bg-amber-400'}`} style={{ width: `${Math.max(pctOverall, 2)}%` }} />
                            </div>
                            <div className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600">Recaudado</span>
                                <span className="text-lg font-black text-emerald-700 tracking-tighter ml-1">{fmt(totalCollectedMonth)}</span>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                            <CompactMetric icon={DollarSign} label="Cuotas" proj={cuotas.proj} coll={cuotas.coll} color={{ bg: 'bg-emerald-50', text: 'text-emerald-500', bar: 'bg-emerald-400' }} />
                            <CompactMetric icon={Landmark} label="Capital Préstamos" proj={capital.proj} coll={capital.coll} color={{ bg: 'bg-sky-50', text: 'text-sky-500', bar: 'bg-sky-400' }} />
                            <CompactMetric icon={Percent} label="Interés Préstamos" proj={interes.proj} coll={interes.coll} color={{ bg: 'bg-amber-50', text: 'text-amber-500', bar: 'bg-amber-400' }} />
                            <CompactMetric icon={Gift} label="Agasajos" proj={agasajos.proj} coll={agasajos.coll} color={{ bg: 'bg-violet-50', text: 'text-violet-500', bar: 'bg-violet-400' }} paidOff={agasajoFullyPaid} paidOffAmount={agasajoYearBilled} />
                            <CompactMetric icon={Briefcase} label="Gastos Admin" proj={gestion.proj} coll={gestion.coll} color={{ bg: 'bg-slate-100', text: 'text-slate-400', bar: 'bg-slate-400' }} />
                            {totalFines > 0 && (
                                <div className="bg-rose-50/60 rounded-2xl border border-rose-100 p-4">
                                    <div className="flex items-center gap-2.5 mb-3">
                                        <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-rose-100"><AlertTriangle className="w-4 h-4 text-rose-500" /></div>
                                        <span className="text-[11px] font-black uppercase tracking-widest text-rose-600 leading-tight">Multas</span>
                                    </div>
                                    <span className="text-xl font-black text-rose-700 tracking-tight">+{fmt(totalFines)}</span>
                                    <p className="text-[10px] font-semibold text-rose-400 mt-1.5">Ingreso extra por atraso</p>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* SECTION 3: Yearly Accumulated — collected / expected */}
            {!isLoading && metrics?.yearlyBreakdown && (() => {
                const yCuotas = getYearlyCollected(CHARGE_TYPE_ALIASES.cuota);
                const yCuotasExp = getYearlyBilled(CHARGE_TYPE_ALIASES.cuota);
                const yInteres = getYearlyCollected(CHARGE_TYPE_ALIASES.loanInterest);
                const yInteresExp = getYearlyBilled(CHARGE_TYPE_ALIASES.loanInterest);
                const yAgasajos = getYearlyCollected(CHARGE_TYPE_ALIASES.agasajo);
                const yAgasajosExp = getYearlyBilled(CHARGE_TYPE_ALIASES.agasajo);
                const yAdmin = getYearlyCollected(CHARGE_TYPE_ALIASES.adminFee);
                const yAdminExp = getYearlyBilled(CHARGE_TYPE_ALIASES.adminFee);
                const yMultas = getYearlyFinesTotal();
                const yTotal = yCuotas + yInteres + yAgasajos + yMultas;
                const yTotalExp = yCuotasExp + yInteresExp + yAgasajosExp + yMultas;

                const YearlyCard = ({ icon: Icon, label, collected, expected, color }: {
                    icon: any; label: string; collected: number; expected: number; color: string;
                }) => {
                    const pct = expected > 0 ? Math.min((collected / expected) * 100, 100) : 0;
                    return (
                        <div className="rounded-xl p-3 border border-slate-100 bg-slate-50/50">
                            <div className="flex items-center gap-2 mb-2">
                                <Icon className={`w-3.5 h-3.5 ${color}`} />
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">{label}</span>
                            </div>
                            <div className="flex items-baseline gap-1.5">
                                <span className={`text-lg font-black tracking-tight ${color}`}>{fmt(collected)}</span>
                                <span className="text-xs font-bold text-slate-300">/</span>
                                <span className="text-xs font-bold text-slate-400">{fmt(expected)}</span>
                            </div>
                            <div className="w-full h-1 bg-slate-200 rounded-full overflow-hidden mt-2">
                                <div className={`h-full rounded-full transition-all duration-1000 ${pct >= 100 ? 'bg-emerald-500' : 'bg-indigo-400'}`} style={{ width: `${Math.max(pct, 2)}%` }} />
                            </div>
                        </div>
                    );
                };

                return (
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Wallet className="w-4 h-4 text-indigo-600" />
                                <h3 className="text-sm font-black text-slate-700 tracking-tight">Recaudación Anual {selectedDate.getFullYear()}</h3>
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">|</span>
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Sin gastos admin</span>
                            </div>
                            <div className="flex items-baseline gap-1.5">
                                <span className="text-lg font-black text-slate-800 tracking-tighter">{fmt(yTotal)}</span>
                                <span className="text-xs font-bold text-slate-300">/</span>
                                <span className="text-xs font-bold text-slate-400">{fmt(yTotalExp)}</span>
                            </div>
                        </div>
                        <div className="p-4 grid grid-cols-2 lg:grid-cols-5 gap-3">
                            <YearlyCard icon={DollarSign} label="Cuotas" collected={yCuotas} expected={yCuotasExp} color="text-emerald-600" />
                            <YearlyCard icon={Percent} label="Intereses" collected={yInteres} expected={yInteresExp} color="text-amber-600" />
                            <YearlyCard icon={Gift} label="Agasajos" collected={yAgasajos} expected={yAgasajosExp} color="text-violet-600" />
                            <YearlyCard icon={Briefcase} label="Gastos Admin" collected={yAdmin} expected={yAdminExp} color="text-slate-500" />
                            <div className="rounded-xl p-3 border border-rose-100 bg-rose-50/50">
                                <div className="flex items-center gap-2 mb-2">
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                                    <span className="text-[10px] font-black uppercase tracking-widest text-rose-500">Multas</span>
                                </div>
                                <span className="text-lg font-black tracking-tight text-rose-600">{fmt(yMultas)}</span>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* SECTION 4: Interest Distribution Table */}
            {distribution && distribution.distribution && (() => {
                const bonus = distribution.bonus;
                const qualifyingCount = distribution.distribution.filter((m: any) => m.reachesThreshold).length;

                return (
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden mb-6">
                        <div className="px-6 py-5 border-b border-slate-100 bg-slate-50/50">
                            <div className="flex items-center gap-2 mb-4">
                                <Users className="w-5 h-5 text-indigo-600" />
                                <h3 className="text-base font-black text-slate-800 tracking-tight">Distribución de Intereses {distribution.year}</h3>
                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest bg-white px-2 py-0.5 rounded border border-slate-100">Artículos 21-26</span>
                            </div>
                            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                                <div className="bg-white rounded-xl p-3 border border-slate-100 shadow-sm">
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Total Intereses</p>
                                    <p className="text-lg font-black text-slate-900 tracking-tight">{fmt(distribution.totalInterest)}</p>
                                </div>
                                <div className="bg-white rounded-xl p-3 border border-slate-100 shadow-sm">
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Aporte Base</p>
                                    <p className="text-lg font-black text-emerald-600 tracking-tight">{fmt(distribution.baseShare)}</p>
                                </div>
                                <div className="bg-white rounded-xl p-3 border border-amber-100 shadow-sm">
                                    <p className="text-[9px] font-black text-amber-500 uppercase tracking-widest mb-1">Umbral 65%</p>
                                    <p className="text-lg font-black text-amber-600 tracking-tight">{fmt(distribution.threshold)}</p>
                                </div>
                                <div className="bg-white rounded-xl p-3 border border-violet-100 shadow-sm">
                                    <p className="text-[9px] font-black text-violet-500 uppercase tracking-widest mb-1">Bono 10% Art. 23</p>
                                    <p className="text-lg font-black text-violet-600 tracking-tight">{fmt(bonus)}</p>
                                </div>
                                <div className="bg-white rounded-xl p-3 border border-slate-100 shadow-sm">
                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Miembros Totales</p>
                                    <p className="text-lg font-black text-slate-900 tracking-tight">{distribution.totalMembers}</p>
                                </div>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="border-b border-slate-100 bg-slate-50/30">
                                        <th className="py-3 px-6 text-[10px] font-black uppercase tracking-widest text-slate-400">#</th>
                                        <th className="py-3 px-4 text-[10px] font-black uppercase tracking-widest text-slate-400">Socio</th>
                                        <th className="py-3 px-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">Interés Generado</th>
                                        <th className="py-3 px-4 text-center text-[10px] font-black uppercase tracking-widest text-slate-400">Calificación</th>
                                        <th className="py-3 px-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">Cálculo Detallado</th>
                                        <th className="py-3 px-6 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">Total Recibir</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {distribution.distribution.map((m: any, i: number) => {
                                        const redistAmount = m.reachesThreshold ? m.payout - distribution.baseShare : 0;
                                        return (
                                            <tr key={m.userId} className={`hover:bg-slate-50/50 transition-colors ${m.reachesThreshold ? '' : 'bg-amber-50/10'}`}>
                                                <td className="py-3.5 px-6">
                                                    <span className="text-[11px] font-bold text-slate-400">{String(i + 1).padStart(2, '0')}</span>
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <span className="text-sm font-black text-slate-900 tracking-tight uppercase">{m.fullName}</span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    <span className={`text-sm font-black ${m.interestGenerated > 0 ? 'text-indigo-600' : 'text-slate-300'}`}>
                                                        {fmt(m.interestGenerated)}
                                                    </span>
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
                                                            <span className="text-[11px] font-bold text-slate-600">{fmt(distribution.baseShare)} <span className="text-[9px] text-slate-400 font-black uppercase">Base</span></span>
                                                            {redistAmount > 0 && <span className="text-[10px] font-bold text-indigo-500">+ {fmt(redistAmount)} <span className="text-[9px] font-black uppercase">Redist. Equitativa</span></span>}
                                                        </div>
                                                    ) : (
                                                        <div className="flex flex-col items-end">
                                                            <span className="text-[11px] font-bold text-slate-600">{fmt(m.interestGenerated)} <span className="text-[9px] text-slate-400 font-black uppercase">Gen.</span></span>
                                                            <span className="text-[10px] font-bold text-violet-500">+ {fmt(bonus)} <span className="text-[9px] font-black uppercase tracking-tighter">Bono 10%</span></span>
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-6 text-right">
                                                    <div className="flex flex-col items-end">
                                                        <span className={`text-base font-black tracking-tight ${m.reachesThreshold ? 'text-emerald-600' : 'text-amber-600'}`}>
                                                            {fmt(m.payout)}
                                                        </span>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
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
                    </div>
                );
            })()}

            {groupId && (
                <LiquidityDetailModal
                    isOpen={showLiquidityModal}
                    onClose={() => setShowLiquidityModal(false)}
                    groupId={groupId}
                    period={monthString}
                    officialCapital={availableCapital}
                    monthLabel={monthLabel}
                    onRefresh={() => setMetricsRefreshKey(k => k + 1)}
                />
            )}
        </div>
    );
}
