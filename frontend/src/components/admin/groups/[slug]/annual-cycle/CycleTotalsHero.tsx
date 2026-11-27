"use client";

import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { roundMoney } from '@/utils/money';
import type { Closeout } from '../annual-closeout/closeoutShared';
import { Legend, PART_COLORS, StackedBar, money, type BarPart } from './cycleUi';

/** La foto del año en una frase y tres barras: qué se devuelve, cuánto ya salió y si alcanza la caja. */
export function CycleTotalsHero({ data, year }: { data: Closeout; year: number }) {
    const sum = (pick: (m: Closeout['members'][number]) => number) => roundMoney(data.members.reduce((s, m) => s + pick(m), 0));
    const parts: BarPart[] = [
        { key: 'fee', label: 'Cuotas ahorradas', value: sum(m => m.feeRefund), color: PART_COLORS.fee },
        { key: 'interest', label: 'Interés ganado', value: sum(m => m.interestRefund), color: PART_COLORS.interest },
        { key: 'agasajo', label: 'Agasajo', value: sum(m => m.agasajoRefund), color: PART_COLORS.agasajo },
        // 2027+: el ahorro extra, los premios y lo cobrado después del cierre.
        ...(data.capital ? [
            { key: 'extra', label: 'Ahorro extra', value: sum(m => m.extraRefund ?? 0), color: PART_COLORS.extra },
            { key: 'reward', label: 'Premios', value: sum(m => m.rewardAmount ?? 0), color: PART_COLORS.reward },
            { key: 'recovery', label: 'Cobrado después', value: sum(m => m.recoveryAmount ?? 0), color: PART_COLORS.recovery },
        ].filter((part) => part.value > 0.004) : []),
    ];
    const { entitlement, paid, remaining } = data.totals;
    const paidPct = entitlement > 0 ? Math.min(100, (paid / entitlement) * 100) : 0;
    const shortfall = roundMoney(Math.max(0, remaining - data.cashAvailable));
    const coverage = remaining > 0.009 ? Math.min(100, Math.max(0, (data.cashAvailable / remaining) * 100)) : 100;

    return (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.4fr_1fr] lg:gap-10">
                <div>
                    <p className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-500">
                        {data.status === 'frozen' ? `Aprobado · ciclo ${year}` : `Vista previa · ciclo ${year}`}
                    </p>
                    <p className="mt-2 text-sm text-slate-600">El grupo devuelve a sus socios</p>
                    <p className="font-mono text-4xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-5xl">{money(entitlement)}</p>
                    <div className="mt-5 space-y-3">
                        <StackedBar parts={parts} total={entitlement} height="h-4" label="Composición de lo que se devuelve" />
                        <Legend parts={parts} />
                    </div>
                    {data.status === 'draft' && <p className="mt-4 text-xs leading-relaxed text-slate-500">Mientras no se apruebe, estos montos cambian con cada cobro.</p>}
                </div>

                <div className="grid content-start gap-5">
                    <div>
                        <div className="flex items-baseline justify-between gap-3">
                            <p className="text-sm font-semibold text-slate-800">Entregado</p>
                            <p className="font-mono text-sm tabular-nums text-slate-600"><strong className="text-slate-950">{money(paid)}</strong> de {money(entitlement)}</p>
                        </div>
                        <div role="progressbar" aria-label="Avance de entregas" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(paidPct)} className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
                            <div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${paidPct}%` }} />
                        </div>
                        <p className="mt-1.5 text-xs text-slate-500">Falta entregar <strong className="font-mono text-slate-800">{money(remaining)}</strong></p>
                    </div>
                    <div className={`rounded-xl border p-4 ${shortfall > 0.009 ? 'border-amber-200 bg-amber-50' : 'border-emerald-100 bg-emerald-50/60'}`}>
                        <div className="flex items-start gap-2.5">
                            {shortfall > 0.009
                                ? <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                                : <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />}
                            <div className="min-w-0 flex-1">
                                <p className={`text-sm font-bold ${shortfall > 0.009 ? 'text-amber-950' : 'text-emerald-950'}`}>
                                    {shortfall > 0.009 ? `Faltan ${money(shortfall)} en caja` : 'La caja alcanza'}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-600">Hay {money(data.cashAvailable)} disponibles para entregar {money(remaining)}.</p>
                                <div role="progressbar" aria-label="Cobertura de caja" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(coverage)} className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white">
                                    <div className={`h-full rounded-full ${shortfall > 0.009 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${coverage}%` }} />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
