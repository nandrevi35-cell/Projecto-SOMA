"use client";

import React from 'react';
import {
    PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase,
    TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck,
    Coins, Percent, CheckCircle2, Calendar,
} from 'lucide-react';
import { useMemberFinance } from './useMemberFinance';
import { useLoanRequests } from './useLoanRequests';
import { useMemberCapital } from './useMemberCapital';
import MemberCapitalCard from '@/components/user/resumen/MemberCapitalCard';
import { fmtMoney2, CONCEPTS, LOAN_CONCEPT_KEYS } from '@/lib/memberFinance';
import KpiTile from '@/components/user/resumen/KpiTile';
import SavingsChart from '@/components/user/resumen/SavingsChart';
import CompositionBar from '@/components/user/resumen/CompositionBar';
import AnnualMatrix from '@/components/user/resumen/AnnualMatrix';
import UpcomingTable from '@/components/user/resumen/UpcomingTable';
import LoanCard from '@/components/user/resumen/LoanCard';
import LoanRequestsCard from '@/components/user/resumen/LoanRequestsCard';

const ICON_MAP: any = { PiggyBank, Wallet, Vault, Banknote, Home, Car, Building2, Landmark, Briefcase, TrendingUp, PieChart, Target, Diamond, Crown, Award, ShieldCheck };

export default function UserGroupResumenPage() {
    const {
        slug, loading, error, group, groupConfig, currentTime, kpis, savingsStacked, composition,
        years, year, matrix, loanViews, charges,
    } = useMemberFinance();
    const loanRequests = useLoanRequests(groupConfig?.loans?.enabled ? slug : undefined);
    // Grupos 2027+: bolsas de capital y ahorro extra (docs/ahorro-extra.md).
    const capital = useMemberCapital(Number(group?.cycle_year) >= 2027 ? slug : undefined);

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

    // La deuda se separa en dos buckets disjuntos (aportes vs préstamo). El desglose
    // fino por concepto vive UNA sola vez, abajo en "Lo que debo" -- las tarjetas solo
    // dan el total + una pista, para no repetir los mismos números tres veces.
    const aportesSlices = composition.filter((s) => !LOAN_CONCEPT_KEYS.has(s.key));
    const prestamoSlices = composition.filter((s) => LOAN_CONCEPT_KEYS.has(s.key));
    const aportesTotal = aportesSlices.reduce((a, s) => a + s.amount, 0);
    const prestamoTotal = prestamoSlices.reduce((a, s) => a + s.amount, 0);
    const aportesCount = aportesSlices.reduce((a, s) => a + s.count, 0);
    const prestamoCount = prestamoSlices.reduce((a, s) => a + s.count, 0);
    const plural = (n: number) => (n === 1 ? 'cargo' : 'cargos');

    return (
        <div className="p-4 md:p-8 max-w-[1200px] mx-auto space-y-6 md:space-y-8">
            {/* Banner */}
            <div className="bg-gradient-to-br from-[#047857] to-[#059669] rounded-3xl p-4 sm:p-6 md:p-8 shadow-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full blur-3xl pointer-events-none translate-x-1/3 -translate-y-1/3" />
                <div className="flex items-center gap-4 md:gap-6 relative z-10">
                    <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-20 md:h-20 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 text-white flex items-center justify-center shadow-lg shrink-0">
                        <Icon className="w-7 h-7 md:w-10 md:h-10" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-emerald-100 font-bold text-xs md:text-sm uppercase tracking-widest">Mi resumen financiero</p>
                        <h1 className="text-xl md:text-3xl font-black text-white tracking-tight truncate">{group?.name}</h1>
                    </div>
                </div>
            </div>

            {/* KPIs — número principal + pista breve (el detalle vive abajo, sin repetir) */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 md:gap-6">
                <KpiTile label="Mi ahorro" value={fmtMoney2(kpis.ahorroTotal)} icon={PiggyBank} tone="emerald"
                    hint="Cuotas y agasajo pagados" hintTone="good" />
                <KpiTile label="Aportes por pagar" value={fmtMoney2(aportesTotal)} icon={Coins} tone="amber"
                    hint={aportesTotal > 0 ? `${aportesCount} ${plural(aportesCount)} pendientes` : 'Sin aportes pendientes'} hintTone={aportesTotal > 0 ? 'default' : 'good'} />
                <KpiTile label="Préstamo por pagar" value={fmtMoney2(prestamoTotal)} icon={Banknote} tone="blue"
                    hint={prestamoTotal > 0 ? `${prestamoCount} ${plural(prestamoCount)} por pagar` : 'Sin préstamos activos'} />
                <KpiTile label="Cumplimiento" value={`${kpis.cumplimiento}%`} icon={Percent} tone="slate"
                    hint={kpis.enMora > 0 ? `${kpis.enMora} ${plural(kpis.enMora)} en mora` : 'Cargos vencidos pagados'} hintTone={kpis.enMora > 0 ? 'danger' : 'good'} />
            </div>

            {/* Próximo vencimiento destacado */}
            {kpis.proximoVencimiento && (
                <div className={`rounded-3xl p-5 md:p-6 border flex flex-wrap items-center gap-4 sm:flex-nowrap ${kpis.proximoVencimiento.liveStatus === 'overdue' ? 'bg-rose-50 border-rose-200' : 'bg-white border-slate-200 shadow-sm'}`}>
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${kpis.proximoVencimiento.liveStatus === 'overdue' ? 'bg-rose-100 text-rose-600' : 'bg-emerald-50 text-emerald-600'}`}>
                        <Calendar className="w-6 h-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">
                            {kpis.proximoVencimiento.liveStatus === 'overdue' ? 'Pago vencido' : 'Tu próximo pago'}
                        </p>
                        <p className="font-black text-slate-900 truncate">
                            {CONCEPTS[kpis.proximoVencimiento.conceptKey].label} · {fmtMoney2(kpis.proximoVencimiento.totalPending)}
                        </p>
                    </div>
                    <div className="w-full text-left sm:w-auto sm:shrink-0 sm:text-right">
                        <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">Vence</p>
                        <p className="font-black text-slate-900">{new Date(kpis.proximoVencimiento.due_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'long' })}</p>
                    </div>
                </div>
            )}

            {/* Mi capital trabajando: bolsas, historia del dinero y retiros (2027+) */}
            {capital.data?.books?.enabled && (
                <MemberCapitalCard data={capital.data} onRequestWithdrawal={capital.requestWithdrawal} onCancelWithdrawal={capital.cancelWithdrawal} />
            )}

            {/* Ahorro (pagado, diferenciado) + Deuda (pendiente, diferenciada) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <SavingsChart points={savingsStacked} />
                <CompositionBar slices={composition} />
            </div>

            {/* Solicitar préstamo: el socio pide y la administración responde */}
            {groupConfig?.loans?.enabled && loanRequests.data && (
                <LoanRequestsCard
                    data={loanRequests.data}
                    currentTime={currentTime}
                    onCreate={loanRequests.create}
                    onCancel={loanRequests.cancel}
                />
            )}

            {/* Préstamos con amortización completa */}
            {loanViews.length > 0 && (
                <div className="space-y-4">
                    <h2 className="text-lg font-black text-slate-800">{loanViews.length > 1 ? 'Mis préstamos' : 'Mi préstamo'}</h2>
                    {loanViews.map((loan) => <LoanCard key={loan.id} loan={loan} />)}
                </div>
            )}

            {/* Próximos vencimientos */}
            <UpcomingTable charges={charges} limit={6} />

            {/* Matriz anual */}
            {years.length > 0 && <AnnualMatrix rows={matrix} year={year} />}

            {charges.length === 0 && (
                <div className="bg-white rounded-3xl border border-slate-100 shadow-sm py-16 text-center">
                    <CheckCircle2 className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                    <h3 className="text-lg font-black text-slate-700">Todavía no tienes movimientos</h3>
                    <p className="mx-auto mt-1 max-w-sm text-slate-500">Aún no hay cuotas ni préstamos registrados.</p>
                </div>
            )}
        </div>
    );
}
