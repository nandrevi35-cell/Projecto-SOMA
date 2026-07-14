"use client";

import React from 'react';
import Link from 'next/link';
import { Banknote, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useMemberFinance } from '../useMemberFinance';
import { fmtMoney2 } from '@/lib/memberFinance';
import LoanCard from '@/components/user/resumen/LoanCard';

export default function UserLoansPage() {
    const { slug, loading, error, loanViews } = useMemberFinance();

    if (loading) return (
        <div className="min-h-screen flex items-center justify-center p-8">
            <div className="w-12 h-12 border-4 border-emerald-500/20 border-t-emerald-600 rounded-full animate-spin" />
        </div>
    );
    if (error) return <div className="min-h-screen flex items-center justify-center text-rose-500 font-bold p-8">{error}</div>;

    const totalRemaining = loanViews.reduce((s, l) => s + l.remaining, 0);

    return (
        <div className="p-4 md:p-8 max-w-[1200px] mx-auto space-y-6">
            <div>
                <Link href={`/groups/${slug}`} className="hidden md:inline-flex items-center gap-2 text-slate-500 hover:text-emerald-700 mb-4 font-semibold text-sm">
                    <ArrowLeft className="w-4 h-4" /> Volver al resumen
                </Link>
                <div className="flex items-center justify-between flex-wrap gap-3">
                    <div>
                        <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                            <Banknote className="w-7 h-7 text-blue-600" /> Mis préstamos
                        </h1>
                        <p className="text-slate-500 font-semibold mt-1">Detalle y amortización de tus créditos en el grupo.</p>
                    </div>
                    {loanViews.length > 0 && (
                        <div className="bg-white px-5 py-3 rounded-2xl border border-slate-200 shadow-sm text-right">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Saldo total</p>
                            <p className="text-2xl font-black text-slate-900 tabular-nums">{fmtMoney2(totalRemaining)}</p>
                        </div>
                    )}
                </div>
            </div>

            {loanViews.length === 0 ? (
                <div className="bg-white rounded-3xl border border-slate-100 shadow-sm py-16 text-center">
                    <CheckCircle2 className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                    <h3 className="text-lg font-black text-slate-700">No tienes préstamos</h3>
                    <p className="text-slate-400 max-w-sm mx-auto mt-1">Cuando solicites y el administrador apruebe un préstamo, aquí verás tu tabla de cuotas.</p>
                </div>
            ) : (
                <div className="space-y-6">
                    {loanViews.map((loan) => <LoanCard key={loan.id} loan={loan} />)}
                </div>
            )}
        </div>
    );
}
