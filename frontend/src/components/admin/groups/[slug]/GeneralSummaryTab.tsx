import React, { useState, useEffect } from 'react';
import { Wallet, TrendingUp, Landmark, DollarSign, Gift, Briefcase, Percent, AlertTriangle, Banknote, ArrowLeft, ArrowRight, Calendar, Target, CheckCircle2, Plus, type LucideIcon } from 'lucide-react';
import LiquidityDetailModal from './LiquidityDetailModal';
import InterestAdjustmentsModal from './InterestAdjustmentsModal';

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
    // Multa congelada al omitir una cuota vencida en el Panel de Suspensión (ver
    // ChargesService.deletePendingFeesForMember) -- cargo propio, no confundir con
    // total_fines (la multa que ya venía embebida en el pago de otro cargo).
    fine: ['fine'],
} as const;
const KNOWN_CHARGE_TYPES = new Set<string>(Object.values(CHARGE_TYPE_ALIASES).flat());

interface MonthlyMetrics {
    projected: { type: string; total_projected: string }[];
    overdue: { type: string; total_overdue: string }[];
    collected: { type: string; total_collected: string; total_fines: string }[];
    settled: { type: string; total_settled: string; total_fines: string }[];
    internalTransfers: { count: number; total: number };
    cashReconciliation: { voucherCount: number; voucherTotal: number; assignedTotal: number; mismatchedCount: number };
    global: {
        availableLiquidity: number;
        totalCollectedAllTime: number;
        totalDisbursedAllTime: number;
        monthlyDisbursed: number;
        remainingBalance: number;
        monthlyLiquidityNet: number;
    };
    yearlyBreakdown: { type: string; total: string; total_fines: string }[];
    yearlySettled: { type: string; total_settled: string; total_fines: string }[];
    yearlyBilled: { type: string; total_billed: string }[];
    interestSimulation?: { monthly: { collected: number; planned: number }; yearly: { collected: number; planned: number } };
}

export default function GeneralSummaryTab({ groupId }: GeneralSummaryTabProps) {
    const [selectedDate, setSelectedDate] = useState(() => new Date());
    const [metrics, setMetrics] = useState<MonthlyMetrics | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [carryoverPrevMonth, setCarryoverPrevMonth] = useState<number | null>(null);
    const [showLiquidityModal, setShowLiquidityModal] = useState(false);
    const [showInterestAdjustments, setShowInterestAdjustments] = useState(false);
    const [metricsRefreshKey, setMetricsRefreshKey] = useState(0);

    const navigateMonth = (dir: 'prev' | 'next') => {
        setSelectedDate(prev => {
            const d = new Date(prev);
            d.setMonth(d.getMonth() + (dir === 'prev' ? -1 : 1));
            return d;
        });
    };

    const selectedYear = selectedDate.getFullYear();
    const selectedMonthIndex = selectedDate.getMonth();
    const monthString = `${selectedYear}-${String(selectedMonthIndex + 1).padStart(2, '0')}`;
    const monthLabel = `${MONTH_NAMES[selectedMonthIndex]} De ${selectedYear}`;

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

    // The adjustment modal can be opened from this section or from the sibling
    // distribution report. Refresh either way, without involving liquidity.
    useEffect(() => {
        const handleInterestSimulationChange = (event: Event) => {
            if ((event as CustomEvent<{ groupId: string }>).detail?.groupId === groupId) {
                setMetricsRefreshKey(key => key + 1);
            }
        };
        window.addEventListener('interest-simulation-adjustments-changed', handleInterestSimulationChange);
        return () => window.removeEventListener('interest-simulation-adjustments-changed', handleInterestSimulationChange);
    }, [groupId]);

    const computeMonthlyNet = (data: MonthlyMetrics) => {
        const assignedCash = (data.collected || []).reduce(
            (sum, row) => sum + Number(row.total_collected || 0) + Number(row.total_fines || 0), 0,
        );
        const totalCollectedLocal = data.cashReconciliation?.voucherTotal ?? assignedCash;

        const disbursed = data.global?.monthlyDisbursed || 0;
        const liquidityNet = data.global?.monthlyLiquidityNet || 0;
        return totalCollectedLocal - disbursed + liquidityNet;
    };

    // Arrastre: suma neta desde Enero hasta el mes anterior (mismo año)
    useEffect(() => {
        if (!groupId) return;
        let cancelled = false;
        const year = selectedYear;
        const currentMonthIdx = selectedMonthIndex; // 0-based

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
    }, [groupId, selectedYear, selectedMonthIndex]);

    const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const getProjected = (typeOptions: readonly string[]) => {
        if (!metrics) return 0;
        return typeOptions.reduce((acc, t) => {
            const row = metrics.projected.find(r => r.type === t);
            return acc + Number(row?.total_projected || 0);
        }, 0);
    };

    const getOverdue = (typeOptions: readonly string[]) =>
        typeOptions.reduce((sum, type) => sum + Number(metrics?.overdue?.find(row => row.type === type)?.total_overdue || 0), 0);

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

    const getSettled = (typeOptions: readonly string[]) => typeOptions.reduce((acc, type) => {
        const row = metrics?.settled?.find(item => item.type === type);
        return { paid: acc.paid + Number(row?.total_settled || 0), fines: acc.fines + Number(row?.total_fines || 0) };
    }, { paid: 0, fines: 0 });

    const metricFor = (types: readonly string[]) => {
        const cash = getCollected(types).paid;
        const settled = getSettled(types).paid;
        return { proj: getProjected(types), cash, settled, coll: cash + settled };
    };
    const cuotas = metricFor(CHARGE_TYPE_ALIASES.cuota);
    const agasajos = metricFor(CHARGE_TYPE_ALIASES.agasajo);
    const capital = metricFor(CHARGE_TYPE_ALIASES.loanCapital);
    const interes = {
        ...metricFor(CHARGE_TYPE_ALIASES.loanInterest),
    };
    const gestion = metricFor(CHARGE_TYPE_ALIASES.adminFee);
    const multasCongeladas = metricFor(CHARGE_TYPE_ALIASES.fine);
    const otros = {
        proj: (metrics?.projected || []).reduce((sum, row) => sum + (KNOWN_CHARGE_TYPES.has(row.type) ? 0 : Number(row.total_projected || 0)), 0),
        cash: (metrics?.collected || []).reduce((sum, row) => sum + (KNOWN_CHARGE_TYPES.has(row.type) ? 0 : Number(row.total_collected || 0)), 0),
        settled: (metrics?.settled || []).reduce((sum, row) => sum + (KNOWN_CHARGE_TYPES.has(row.type) ? 0 : Number(row.total_settled || 0)), 0),
    };
    const otherCovered = otros.cash + otros.settled;

    // "Multas" combina dos cosas, igual que en el resumen anual (ver yMultas más abajo):
    // el recargo embebido en el pago de otro cargo (total_fines) MÁS lo cobrado en
    // cuotas propias de tipo 'fine' (multas congeladas del panel de Suspensión que se
    // liquidaron este mes) -- sin sumar esto último, la tarjeta mensual mostraba menos
    // de lo que realmente se cobró por mora en el mes.
    const cashFines = (metrics?.collected || []).reduce((acc, r) => acc + Number(r.total_fines || 0), 0) + multasCongeladas.cash;
    const settledFines = (metrics?.settled || []).reduce((acc, r) => acc + Number(r.total_fines || 0), 0) + multasCongeladas.settled;
    const totalFines = cashFines + settledFines;
    const overdueItems = [
        { label: 'Cuotas', amount: getOverdue(CHARGE_TYPE_ALIASES.cuota) },
        { label: 'Capital préstamos', amount: getOverdue(CHARGE_TYPE_ALIASES.loanCapital) },
        { label: 'Interés préstamos', amount: getOverdue(CHARGE_TYPE_ALIASES.loanInterest) },
        { label: 'Agasajos', amount: getOverdue(CHARGE_TYPE_ALIASES.agasajo) },
        { label: 'Administración', amount: getOverdue(CHARGE_TYPE_ALIASES.adminFee) },
        { label: 'Multas pendientes', amount: getOverdue(CHARGE_TYPE_ALIASES.fine) },
        { label: 'Otros cargos', amount: (metrics?.overdue || []).reduce((sum, row) => sum + (KNOWN_CHARGE_TYPES.has(row.type) ? 0 : Number(row.total_overdue || 0)), 0) },
    ].filter(item => item.amount > 0.009);
    const totalOverdue = overdueItems.reduce((sum, item) => sum + item.amount, 0);
    const monthlySimulation = metrics?.interestSimulation?.monthly;
    const hasMonthlySimulation = Math.abs(monthlySimulation?.collected || 0) > 0.009 || Math.abs(monthlySimulation?.planned || 0) > 0.009;
    const monthlyDisbursed = metrics?.global.monthlyDisbursed || 0;
    const remainingBalance = metrics?.global.remainingBalance || 0;
    const monthlyLiquidityNet = metrics?.global.monthlyLiquidityNet || 0;

    const totalProjectedMonth = cuotas.proj + agasajos.proj + capital.proj + interes.proj + gestion.proj + multasCongeladas.proj + otros.proj;
    const totalCashAssigned = cuotas.cash + agasajos.cash + capital.cash + interes.cash + gestion.cash + cashFines + otros.cash;
    const totalSettled = cuotas.settled + agasajos.settled + capital.settled + interes.settled + gestion.settled + settledFines + otros.settled;
    const totalCoveredMonth = totalCashAssigned + totalSettled;
    const cashReconciliation = metrics?.cashReconciliation;
    const monthlyCash = cashReconciliation?.voucherTotal ?? totalCashAssigned;
    const cashDifference = (cashReconciliation?.voucherTotal || 0) - totalCashAssigned;
    const cashMatches = !!cashReconciliation && cashReconciliation.mismatchedCount === 0 && Math.abs(cashDifference) < 0.01;
    const transfersMatch = Math.abs((metrics?.internalTransfers?.total || 0) - totalSettled) < 0.01;
    const pctOverall = totalProjectedMonth > 0 ? Math.min((totalCoveredMonth / totalProjectedMonth) * 100, 100) : 0;
    const netChangeThisMonth = monthlyCash - monthlyDisbursed + monthlyLiquidityNet;
    const availableCapital = (carryoverPrevMonth ?? 0) + netChangeThisMonth;

    const CompactMetric = ({ icon: Icon, label, proj, coll, cash, settled, color, paidOff, paidOffAmount, onClick }: {
        icon: LucideIcon; label: string; proj: number; coll: number; cash: number; settled: number;
        color: { bg: string; text: string; bar: string };
        paidOff?: boolean; paidOffAmount?: number; onClick?: () => void;
    }) => {
        const pct = proj > 0 ? (coll / proj) * 100 : 0;
        const bounded = Math.min(pct, 100);
        if (paidOff) {
            return (
                <div onClick={onClick} className={`bg-emerald-50/60 rounded-2xl border border-emerald-100 p-4 ${onClick ? 'cursor-pointer transition hover:shadow-md' : ''}`}>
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
                    {settled > 0.009 && <p className="mt-1 text-[10px] text-slate-600">Comprobantes {fmt(cash)} · Liquidaciones {fmt(settled)}</p>}
                </div>
            );
        }
        return (
            <div onClick={onClick} className={`bg-white rounded-2xl border border-slate-100 p-4 transition-all hover:shadow-md ${onClick ? 'cursor-pointer' : ''}`}>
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
                <p className="text-[10px] font-semibold text-slate-400">Previsto este mes: {fmt(proj)}</p>
                {settled > 0.009 && <p className="mt-1 text-[10px] font-semibold text-slate-600">Comprobantes {fmt(cash)} · Liquidaciones {fmt(settled)}</p>}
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
    const getYearlySettled = (types: readonly string[]) => types.reduce((sum, type) =>
        sum + Number(metrics?.yearlySettled?.find(row => row.type === type)?.total_settled || 0), 0);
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
    const getYearlySettledFinesTotal = () => (metrics?.yearlySettled || []).reduce(
        (sum, row) => sum + Number(row.total_fines || 0), 0,
    );

    // Agasajo se factura como un fondo con meta fija por socio, no una cuota recurrente
    // indefinida: una vez que no queda saldo pendiente (proj === 0) y el grupo sí llegó a
    // facturar agasajo en algún momento del año (billed > 0), el fondo quedó completo.
    const agasajoYearBilled = getYearlyBilled(CHARGE_TYPE_ALIASES.agasajo);
    // Un fondo completo no debe ocultar un cobro ocurrido en el mes seleccionado.
    const agasajoFullyPaid = agasajos.proj === 0 && agasajos.coll < 0.01 && agasajoYearBilled > 0;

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
                        <div className="mt-3 flex items-center gap-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/card:opacity-100">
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
                        <span className="hidden text-[10px] font-bold uppercase tracking-wider text-slate-400 sm:inline">Proyectado vs Real</span>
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
                        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
                            <div className="flex items-center gap-2">
                                <Target className="w-4 h-4 text-slate-400" />
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Previsto del mes</span>
                                <span className="text-lg font-black text-slate-600 tracking-tighter ml-1">{fmt(totalProjectedMonth)}</span>
                            </div>
                            <div className="h-2 w-full flex-1 overflow-hidden rounded-full bg-slate-100 sm:w-auto">
                                <div className={`h-full rounded-full transition-all duration-1000 ${pctOverall >= 100 ? 'bg-emerald-500' : 'bg-amber-400'}`} style={{ width: `${Math.max(pctOverall, 2)}%` }} />
                            </div>
                            <div className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600">Recaudado / liquidado</span>
                                <span className="text-lg font-black text-emerald-700 tracking-tighter ml-1">{fmt(totalCoveredMonth)}</span>
                            </div>
                        </div>
                        <p className="-mt-2 mb-4 text-xs text-slate-600">Entró por comprobantes {fmt(monthlyCash)} · Se liquidó con ahorro previo {fmt(totalSettled)}. Solo los comprobantes aumentan la caja.</p>
                        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
                            <CompactMetric icon={DollarSign} label="Cuotas" proj={cuotas.proj} coll={cuotas.coll} cash={cuotas.cash} settled={cuotas.settled} color={{ bg: 'bg-emerald-50', text: 'text-emerald-500', bar: 'bg-emerald-400' }} />
                            <CompactMetric icon={Landmark} label="Capital Préstamos" proj={capital.proj} coll={capital.coll} cash={capital.cash} settled={capital.settled} color={{ bg: 'bg-sky-50', text: 'text-sky-500', bar: 'bg-sky-400' }} />
                            <CompactMetric icon={Percent} label="Interés Préstamos" proj={interes.proj} coll={interes.coll} cash={interes.cash} settled={interes.settled} color={{ bg: 'bg-amber-50', text: 'text-amber-500', bar: 'bg-amber-400' }} onClick={() => setShowInterestAdjustments(true)} />
                            <CompactMetric icon={Gift} label="Agasajos" proj={agasajos.proj} coll={agasajos.coll} cash={agasajos.cash} settled={agasajos.settled} color={{ bg: 'bg-violet-50', text: 'text-violet-500', bar: 'bg-violet-400' }} paidOff={agasajoFullyPaid} paidOffAmount={agasajoYearBilled} />
                            <CompactMetric icon={Briefcase} label="Gastos Admin" proj={gestion.proj} coll={gestion.coll} cash={gestion.cash} settled={gestion.settled} color={{ bg: 'bg-slate-100', text: 'text-slate-400', bar: 'bg-slate-400' }} />
                            {(Math.abs(otros.proj) > 0.009 || Math.abs(otherCovered) > 0.009) && <CompactMetric icon={Banknote} label="Otros cobros" proj={otros.proj} coll={otherCovered} cash={otros.cash} settled={otros.settled} color={{ bg: 'bg-slate-100', text: 'text-slate-600', bar: 'bg-slate-500' }} />}
                            {totalFines > 0 && (
                                <div className="bg-rose-50/60 rounded-2xl border border-rose-100 p-4">
                                    <div className="flex items-center gap-2.5 mb-3">
                                        <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-rose-100"><AlertTriangle className="w-4 h-4 text-rose-500" /></div>
                                        <span className="text-[11px] font-black uppercase tracking-widest text-rose-600 leading-tight">Multas</span>
                                    </div>
                                    <span className="text-xl font-black text-rose-700 tracking-tight">+{fmt(totalFines)}</span>
                                    <p className="text-[10px] font-semibold text-rose-600 mt-1.5">Comprobantes {fmt(cashFines)} · Liquidaciones {fmt(settledFines)}</p>
                                </div>
                            )}
                        </div>
                        <div className="mt-5 border-t border-slate-200 pt-4">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Conciliación · {monthLabel}</p>
                            <p className="mt-1 text-xs text-slate-600">Cada pago o liquidación figura en la fecha en que saldó el cargo, aunque el cargo sea de otro período. El previsto descuenta lo cubierto antes del mes y no incluye deudas anteriores.</p>
                            {cashMatches
                                ? <p className="mt-2 text-xs font-semibold text-emerald-700">{cashReconciliation?.voucherCount || 0} comprobantes conciliados · {fmt(cashReconciliation?.voucherTotal || 0)} ingresados y asignados.</p>
                                : <p role="alert" className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">Revisar conciliación: {fmt(cashReconciliation?.voucherTotal || 0)} en comprobantes, {fmt(cashReconciliation?.assignedTotal || 0)} asignados y {fmt(totalCashAssigned)} mostrados como efectivo; {cashReconciliation?.mismatchedCount || 0} comprobantes con diferencia.</p>}
                            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
                                    <div className="flex items-center justify-between gap-3"><span className="text-xs font-bold text-amber-900">Pendiente de meses anteriores</span><span className="font-black tabular-nums text-amber-950">{fmt(totalOverdue)}</span></div>
                                    {overdueItems.length > 0 && <p className="mt-1 text-xs text-amber-800">{overdueItems.map(item => `${item.label}: ${fmt(item.amount)}`).join(' · ')}</p>}
                                    <p className="mt-1 text-[11px] text-amber-800">Se muestra aparte; no aumenta el previsto de este mes.</p>
                                </div>
                                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                                    <div className="flex items-center justify-between gap-3"><span className="text-xs font-bold text-slate-700">Compensaciones internas</span><span className="font-black tabular-nums text-slate-900">{fmt(metrics?.internalTransfers?.total || 0)}</span></div>
                                    <p className="mt-1 text-[11px] text-slate-600">{metrics?.internalTransfers?.count || 0} traspasos que saldaron cargos este mes. Figuran en «Saldado», pero no como entrada nueva de caja ni en Capital Disponible.</p>
                                    {!transfersMatch && <p role="alert" className="mt-1 text-xs font-bold text-rose-700">Revisar conciliación: el detalle de liquidaciones suma {fmt(totalSettled)}.</p>}
                                </div>
                            </div>
                            {hasMonthlySimulation && <p className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900">Escenario de intereses, solo simulación: cobrado {fmt(Math.max(0, interes.coll + (monthlySimulation?.collected || 0)))} · previsto {fmt(Math.max(0, interes.proj + (monthlySimulation?.planned || 0)))}. No modifica lo ingresado en caja.</p>}
                        </div>
                    </div>
                )}
            </div>

            {/* SECTION 3: Yearly Accumulated — collected / expected */}
            {!isLoading && metrics?.yearlyBreakdown && (() => {
                const yCuotasCash = getYearlyCollected(CHARGE_TYPE_ALIASES.cuota);
                const yCuotasSettled = getYearlySettled(CHARGE_TYPE_ALIASES.cuota);
                const yCuotas = yCuotasCash + yCuotasSettled;
                const yCuotasExp = getYearlyBilled(CHARGE_TYPE_ALIASES.cuota);
                const yInteresCash = getYearlyCollected(CHARGE_TYPE_ALIASES.loanInterest);
                const yInteresSettled = getYearlySettled(CHARGE_TYPE_ALIASES.loanInterest);
                const yInteres = yInteresCash + yInteresSettled;
                const yInteresExp = getYearlyBilled(CHARGE_TYPE_ALIASES.loanInterest);
                const yAgasajosCash = getYearlyCollected(CHARGE_TYPE_ALIASES.agasajo);
                const yAgasajosSettled = getYearlySettled(CHARGE_TYPE_ALIASES.agasajo);
                const yAgasajos = yAgasajosCash + yAgasajosSettled;
                const yAgasajosExp = getYearlyBilled(CHARGE_TYPE_ALIASES.agasajo);
                const yAdminCash = getYearlyCollected(CHARGE_TYPE_ALIASES.adminFee);
                const yAdminSettled = getYearlySettled(CHARGE_TYPE_ALIASES.adminFee);
                const yAdmin = yAdminCash + yAdminSettled;
                const yAdminExp = getYearlyBilled(CHARGE_TYPE_ALIASES.adminFee);
                const yMultasCash = getYearlyFinesTotal() + getYearlyCollected(CHARGE_TYPE_ALIASES.fine);
                const yMultasSettled = getYearlySettledFinesTotal() + getYearlySettled(CHARGE_TYPE_ALIASES.fine);
                const yFineChargesExp = getYearlyBilled(CHARGE_TYPE_ALIASES.fine);
                const yMultas = yMultasCash + yMultasSettled;
                const yTotal = yCuotas + yInteres + yAgasajos + yMultas;
                const yTotalExp = yCuotasExp + yInteresExp + yAgasajosExp + yFineChargesExp;
                const yearlySimulation = metrics.interestSimulation?.yearly;
                const hasYearlySimulation = Math.abs(yearlySimulation?.collected || 0) > 0.009 || Math.abs(yearlySimulation?.planned || 0) > 0.009;

                const YearlyCard = ({ icon: Icon, label, collected, expected, cash, settled, color, onClick }: {
                    icon: LucideIcon; label: string; collected: number; expected: number; cash: number; settled: number; color: string; onClick?: () => void;
                }) => {
                    const pct = expected > 0 ? Math.min((collected / expected) * 100, 100) : 0;
                    return (
                        <div onClick={onClick} className={`rounded-xl border border-slate-100 bg-slate-50/50 p-3 ${onClick ? 'cursor-pointer transition hover:shadow-md' : ''}`}>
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
                            {settled > 0.009 && <p className="mt-2 text-[10px] text-slate-600">Comprobantes {fmt(cash)} · Liquidaciones {fmt(settled)}</p>}
                        </div>
                    );
                };

                return (
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Wallet className="w-4 h-4 text-indigo-600" />
                                <h3 className="text-sm font-black text-slate-700 tracking-tight">Cargos cubiertos {selectedDate.getFullYear()}</h3>
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">|</span>
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Sin capital de préstamos ni gestión</span>
                            </div>
                            <div className="flex items-baseline gap-1.5">
                                <span className="text-lg font-black text-slate-800 tracking-tighter">{fmt(yTotal)}</span>
                                <span className="text-xs font-bold text-slate-300">/</span>
                                <span className="text-xs font-bold text-slate-400">{fmt(yTotalExp)}</span>
                            </div>
                        </div>
                        <div className="p-4 grid grid-cols-2 lg:grid-cols-5 gap-3">
                            <YearlyCard icon={DollarSign} label="Cuotas" collected={yCuotas} expected={yCuotasExp} cash={yCuotasCash} settled={yCuotasSettled} color="text-emerald-600" />
                            <YearlyCard icon={Percent} label="Intereses" collected={yInteres} expected={yInteresExp} cash={yInteresCash} settled={yInteresSettled} color="text-amber-600" onClick={() => setShowInterestAdjustments(true)} />
                            <YearlyCard icon={Gift} label="Agasajos" collected={yAgasajos} expected={yAgasajosExp} cash={yAgasajosCash} settled={yAgasajosSettled} color="text-violet-600" />
                            <YearlyCard icon={Briefcase} label="Gastos Admin" collected={yAdmin} expected={yAdminExp} cash={yAdminCash} settled={yAdminSettled} color="text-slate-500" />
                            <div className="rounded-xl p-3 border border-rose-100 bg-rose-50/50">
                                <div className="flex items-center gap-2 mb-2">
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                                    <span className="text-[10px] font-black uppercase tracking-widest text-rose-500">Multas</span>
                                </div>
                                <span className="text-lg font-black tracking-tight text-rose-600">{fmt(yMultas)}</span>
                                {yMultasSettled > 0.009 && <p className="mt-2 text-[10px] text-rose-700">Comprobantes {fmt(yMultasCash)} · Liquidaciones {fmt(yMultasSettled)}</p>}
                            </div>
                        </div>
                        <p className="px-4 pb-3 text-xs text-slate-600">Incluye cargos saldados con ahorro previo; esas liquidaciones no son nuevas entradas de caja.</p>
                        {hasYearlySimulation && <p className="border-t border-violet-100 bg-violet-50/60 px-4 py-2 text-xs text-violet-900">Escenario anual de intereses, solo simulación: cobrado {fmt(Math.max(0, yInteres + (yearlySimulation?.collected || 0)))} · planificado {fmt(Math.max(0, yInteresExp + (yearlySimulation?.planned || 0)))}. No forma parte de la recaudación real.</p>}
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
            {groupId && <InterestAdjustmentsModal isOpen={showInterestAdjustments} onClose={() => setShowInterestAdjustments(false)} groupId={groupId} year={selectedDate.getFullYear()} />}
        </div>
    );
}
