"use client";

import React from 'react';
import Link from 'next/link';
import {
    PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase,
    TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck,
    Coins, Percent, CheckCircle2, ArrowRight, Calendar,
} from 'lucide-react';
import { useMemberFinance } from './useMemberFinance';
import { fmtMoney2, CONCEPTS, LOAN_CONCEPT_KEYS } from '@/lib/memberFinance';
import KpiTile, { KpiBreakdownItem } from '@/components/user/resumen/KpiTile';
import SavingsChart from '@/components/user/resumen/SavingsChart';
import CompositionBar from '@/components/user/resumen/CompositionBar';
import ConceptBreakdown from '@/components/user/resumen/ConceptBreakdown';
import AnnualMatrix from '@/components/user/resumen/AnnualMatrix';
import UpcomingTable from '@/components/user/resumen/UpcomingTable';
import LoanCard from '@/components/user/resumen/LoanCard';

const ICON_MAP: any = { PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck };

export default function UserGroupResumenPage() {
    const {
        slug, loading, error, group, kpis, savingsStacked, composition, breakdown,
        years, year, setYear, matrix, loanViews, charges,
    } = useMemberFinance();

    if (loading) return (
        <div className="min-h-screen flex items-center justify-center p-8">
            <div className="flex flex-col items-center gap-4">
                <div className="w-12 h-12 border-4 border-emerald-500/20 border-t-emerald-600 rounded-full animate-spin" />
                <p className="text-slate-500 font-bold animate-pulse">Cargando tu resumen…</p>
            </div>
        </div>
    );

    if (error) return <div className="min-h-screen flex items-center justify-center text-rose-500 font-bold p-8">{error}</div>;

    const Icon = ICON_MAP[group?.icon || 'PiggyBank'] || PiggyBank;
    const activeLoan = loanViews.find((l) => l.remaining > 0) || loanViews[0];

    // Desgloses de cada KPI (nada mezclado, cada línea nombra su concepto).
    const ahorroBd: KpiBreakdownItem[] = [
        { label: 'Cuotas', value: fmtMoney2(kpis.ahorroCuotas), color: CONCEPTS.fee.color },
        ...(kpis.ahorroAgasajo > 0 ? [{ label: 'Agasajo', value: fmtMoney2(kpis.ahorroAgasajo), color: CONCEPTS.agasajo.color }] : []),
    ];

    // La deuda se separa en dos buckets disjuntos (aportes vs préstamo), tomando la
    // misma composición por concepto que "Lo que debo" -- así cada tarjeta dice DE QUÉ.
    const aportesSlices = composition.filter((s) => !LOAN_CONCEPT_KEYS.has(s.key));
    const prestamoSlices = composition.filter((s) => LOAN_CONCEPT_KEYS.has(s.key));
    const aportesTotal = aportesSlices.reduce((a, s) => a + s.amount, 0);
    const prestamoTotal = prestamoSlices.reduce((a, s) => a + s.amount, 0);
    const aportesBd: KpiBreakdownItem[] = aportesSlices.map((s) => ({ label: CONCEPTS[s.key].short, value: fmtMoney2(s.amount), color: s.color }));
    const prestamoBd: KpiBreakdownItem[] = prestamoSlices.map((s) => ({ label: CONCEPTS[s.key].short, value: fmtMoney2(s.amount), color: s.color }));

    return (
        <div className="p-4 md:p-8 max-w-[1200px] mx-auto space-y-6 md:space-y-8">
            {/* Banner */}
            <div className="bg-gradient-to-br from-[#047857] to-[#059669] rounded-3xl p-6 md:p-8 shadow-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full blur-3xl pointer-events-none translate-x-1/3 -translate-y-1/3" />
                <div className="flex items-center gap-4 md:gap-6 relative z-10">
                    <div className="w-14 h-14 md:w-20 md:h-20 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 text-white flex items-center justify-center shadow-lg shrink-0">
                        <Icon className="w-7 h-7 md:w-10 md:h-10" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-emerald-100 font-bold text-xs md:text-sm uppercase tracking-widest">Mi resumen financiero</p>
                        <h1 className="text-xl md:text-3xl font-black text-white tracking-tight truncate">{group?.name}</h1>
                    </div>
                </div>
            </div>

            {/* KPIs — cada uno desglosado en sus conceptos (aportes y préstamo separados) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
                <KpiTile label="Mi ahorro" value={fmtMoney2(kpis.ahorroTotal)} icon={PiggyBank} tone="emerald" breakdown={ahorroBd} />
                <KpiTile label="Aportes por pagar" value={fmtMoney2(aportesTotal)} icon={Coins} tone="amber"
                    breakdown={aportesBd} hint="Sin aportes pendientes" hintTone="good" />
                <KpiTile label="Préstamo por pagar" value={fmtMoney2(prestamoTotal)} icon={Banknote} tone="blue"
                    breakdown={prestamoBd} hint="Sin préstamos activos" />
                <KpiTile label="Cumplimiento" value={`${kpis.cumplimiento}%`} icon={Percent} tone="slate"
                    hint={kpis.enMora > 0 ? `${kpis.enMora} ${kpis.enMora === 1 ? 'cargo' : 'cargos'} en mora` : 'Cargos vencidos pagados'} hintTone={kpis.enMora > 0 ? 'danger' : 'good'} />
            </div>

            {/* Próximo vencimiento destacado */}
            {kpis.proximoVencimiento && (
                <div className={`rounded-3xl p-5 md:p-6 border flex items-center gap-4 ${kpis.proximoVencimiento.liveStatus === 'overdue' ? 'bg-rose-50 border-rose-200' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${kpis.proximoVencimiento.liveStatus === 'overdue' ? 'bg-rose-100 text-rose-600' : 'bg-emerald-50 text-emerald-600'}`}>
                        <Calendar className="w-6 h-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                            {kpis.proximoVencimiento.liveStatus === 'overdue' ? 'Pago vencido' : 'Tu próximo pago'}
                        </p>
                        <p className="font-black text-slate-900 truncate">
                            {fmtMoney2(kpis.proximoVencimiento.totalPending)} · vence el {new Date(kpis.proximoVencimiento.due_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'long' })}
                        </p>
                    </div>
                    <Link href={`/groups/${slug}/pagos`} className="shrink-0 inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm px-4 py-2.5 rounded-xl transition">
                        Ver aportes <ArrowRight className="w-4 h-4" />
                    </Link>
                </div>
            )}

            {/* Ahorro + Composición */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <SavingsChart points={savingsStacked} />
                <CompositionBar slices={composition} />
            </div>

            {/* Desglose por concepto (máxima especificidad) */}
            <ConceptBreakdown stats={breakdown} />

            {/* Préstamo destacado */}
            {activeLoan && (
                <div>
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-lg font-black text-slate-800">Mi préstamo</h2>
                        {loanViews.length > 1 && (
                            <Link href={`/groups/${slug}/prestamos`} className="text-sm font-bold text-emerald-600 hover:text-emerald-700 inline-flex items-center gap-1">
                                Ver los {loanViews.length} <ArrowRight className="w-4 h-4" />
                            </Link>
                        )}
                    </div>
                    <LoanCard loan={activeLoan} compact />
                </div>
            )}

            {/* Próximos vencimientos */}
            <UpcomingTable charges={charges} limit={6} />

            {/* Matriz anual */}
            {years.length > 0 && <AnnualMatrix rows={matrix} years={years} year={year} onYear={setYear} />}

            {charges.length === 0 && (
                <div className="bg-white rounded-3xl border border-slate-100 shadow-sm py-16 text-center">
                    <CheckCircle2 className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                    <h3 className="text-lg font-black text-slate-700">Todavía no tienes movimientos</h3>
                    <p className="text-slate-400 max-w-sm mx-auto mt-1">Cuando el administrador genere tus cuotas o préstamos, aquí verás todo tu detalle.</p>
                </div>
            )}
        </div>
    );
}
