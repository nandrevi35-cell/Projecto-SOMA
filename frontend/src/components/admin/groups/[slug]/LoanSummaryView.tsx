import React, { useMemo } from 'react';
import { AlertTriangle, ArrowRight, BadgeDollarSign, CalendarDays, CheckCircle2, CircleDollarSign, Landmark, RefreshCw, TrendingUp, Users } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import { checkOverdue, computeLoanSplit } from '@/utils/financialUtils';

interface LoanSummaryViewProps {
    loans: any[];
    fees: Fee[];
    members: any[];
    currentTime: Date;
    onSelectMember: (memberId: string) => void;
    onRestructure: (loan: any) => void;
}

const money = (value: number) => `$${value.toFixed(2)}`;

const loanIdOf = (fee: Fee): string | undefined =>
    (fee as any).loan_id || fee.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1] || undefined;

const periodOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/** Portada operativa de Préstamos: responde primero qué capital está activo y qué requiere acción este mes. */
export default function LoanSummaryView({ loans, fees, members, currentTime, onSelectMember, onRestructure }: LoanSummaryViewProps) {
    const currentPeriod = periodOf(currentTime);

    const data = useMemo(() => {
        const activeLoans = loans.filter(loan => ['active', 'approved'].includes(loan.status));
        const currentPaymentAllocations = new Set<string>();
        let collectedThisMonth = 0;

        fees.forEach(fee => {
            if (!['loan_capital', 'loan_interest', 'loan_payment'].includes(fee.type)) return;
            (fee.vouchers || []).forEach((voucher: any) => {
                const allocationKey = voucher.allocation_id || `${fee.id}:${voucher.id || voucher.date}:${voucher.amount}`;
                if (currentPaymentAllocations.has(allocationKey)) return;
                if (String(voucher.date || '').slice(0, 7) !== currentPeriod) return;
                currentPaymentAllocations.add(allocationKey);
                collectedThisMonth += Number(voucher.amount || 0);
            });
        });

        const rows = activeLoans.map(loan => {
            const loanFees = fees.filter(fee => loanIdOf(fee) === loan.id);
            const split = computeLoanSplit(loan);
            let capitalPending = 0;
            let currentExpected = 0;
            let currentPending = 0;
            let overdue = false;
            let paidCapital = 0;

            loanFees.forEach(fee => {
                const amount = Number(fee.amount || 0);
                const paid = Math.max(0, Number(fee.paid_amount || 0) - Number(fee.fine_amount || 0));
                const pending = Math.max(0, amount - paid);
                const isLegacy = fee.type === 'loan_payment';
                const capitalBase = fee.type === 'loan_capital' ? amount : isLegacy ? Math.min(amount, split.capitalPerMonth) : 0;
                const capitalPaid = fee.type === 'loan_capital'
                    ? Math.min(capitalBase, paid)
                    : isLegacy ? Math.min(capitalBase, paid) : 0;
                capitalPending += Math.max(0, capitalBase - capitalPaid);
                paidCapital += capitalPaid;

                if (fee.period === currentPeriod) {
                    currentExpected += amount;
                    currentPending += pending;
                }
                if (pending > 0.009 && checkOverdue(fee, currentTime)) overdue = true;
            });

            const member = members.find(member => member.id === loan.user_id || member.user_id === loan.user_id);
            const memberName = `${member?.last_name || ''} ${member?.second_last_name || ''} ${member?.first_name || ''} ${member?.middle_name || ''}`.replace(/\s+/g, ' ').trim() || 'Miembro no disponible';
            const originalCapital = Number(loan.original_amount ?? loan.amount ?? 0);
            const progress = originalCapital > 0 ? Math.min(100, Math.max(0, (paidCapital / originalCapital) * 100)) : 0;
            const nextPending = loanFees
                .filter(fee => fee.status !== 'paid' && Number(fee.amount) - Number(fee.paid_amount || 0) > 0.009)
                .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())[0];

            return {
                loan, member, memberName, capitalPending, currentExpected, currentPending,
                overdue, progress, nextPending,
            };
        }).sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.capitalPending - a.capitalPending);

        const capitalActive = rows.reduce((sum, row) => sum + row.capitalPending, 0);
        const expectedThisMonth = rows.reduce((sum, row) => sum + row.currentExpected, 0);
        const pendingThisMonth = rows.reduce((sum, row) => sum + row.currentPending, 0);
        return { rows, capitalActive, expectedThisMonth, pendingThisMonth, collectedThisMonth, overdueCount: rows.filter(row => row.overdue).length };
    }, [loans, fees, members, currentPeriod, currentTime]);

    const metricCards = [
        { label: 'Capital activo', value: money(data.capitalActive), hint: `${data.rows.length} préstamo${data.rows.length === 1 ? '' : 's'} activo${data.rows.length === 1 ? '' : 's'}`, icon: Landmark, tone: 'emerald' },
        { label: 'Recaudado este mes', value: money(data.collectedThisMonth), hint: `Planificado: ${money(data.expectedThisMonth)}`, icon: TrendingUp, tone: 'sky' },
        { label: 'Pendiente del mes', value: money(data.pendingThisMonth), hint: data.pendingThisMonth > 0 ? 'Aún por recibir' : 'Al día', icon: CircleDollarSign, tone: 'amber' },
        { label: 'Requieren atención', value: String(data.overdueCount), hint: data.overdueCount === 1 ? 'Préstamo vencido' : 'Préstamos vencidos', icon: AlertTriangle, tone: 'rose' },
    ] as const;

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                {metricCards.map(card => {
                    const Icon = card.icon;
                    const tones = {
                        emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100', sky: 'bg-sky-50 text-sky-600 border-sky-100',
                        amber: 'bg-amber-50 text-amber-600 border-amber-100', rose: 'bg-rose-50 text-rose-600 border-rose-100',
                    }[card.tone];
                    return (
                        <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{card.label}</p>
                                    <p className="mt-2 text-xl font-black tabular-nums text-slate-800">{card.value}</p>
                                    <p className="mt-1 text-[11px] font-bold text-slate-400">{card.hint}</p>
                                </div>
                                <div className={`rounded-xl border p-2.5 ${tones}`}><Icon className="h-4 w-4" /></div>
                            </div>
                        </div>
                    );
                })}
            </div>

            <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
                <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h3 className="font-black text-slate-800">Préstamos activos</h3>
                        <p className="mt-0.5 text-xs font-medium text-slate-400">Capital pendiente, estado del mes y acceso directo al cobro.</p>
                    </div>
                    <div className="inline-flex items-center gap-2 self-start rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">
                        <CalendarDays className="h-4 w-4 text-emerald-600" /> {currentTime.toLocaleDateString('es-EC', { month: 'long', year: 'numeric' })}
                    </div>
                </div>

                {data.rows.length === 0 ? (
                    <div className="py-16 text-center">
                        <BadgeDollarSign className="mx-auto h-10 w-10 text-slate-200" />
                        <p className="mt-3 font-bold text-slate-400">No hay préstamos activos.</p>
                    </div>
                ) : (
                    <div className="divide-y divide-slate-100">
                        {data.rows.map(({ loan, member, memberName, capitalPending, currentExpected, currentPending, overdue, progress, nextPending }) => (
                            <div key={loan.id} className={`p-4 transition-colors hover:bg-slate-50/70 ${overdue ? 'border-l-4 border-l-rose-500' : ''}`}>
                                <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                                    <button onClick={() => member && onSelectMember(member.id)} className="min-w-0 flex-1 text-left group">
                                        <div className="flex items-center gap-3">
                                            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${overdue ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'}`}>
                                                <Users className="h-4 w-4" />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="truncate font-bold text-slate-800 group-hover:text-emerald-700">{memberName}</p>
                                                <p className="text-xs font-medium text-slate-400">Préstamo inicial: {money(Number(loan.original_amount ?? loan.amount ?? 0))} · {Number(loan.interest_rate || 0).toFixed(1)}%</p>
                                            </div>
                                        </div>
                                    </button>

                                    <div className="grid grid-cols-2 gap-x-7 gap-y-2 text-sm sm:grid-cols-3 lg:min-w-[430px]">
                                        <div><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Capital pendiente</p><p className="mt-0.5 font-black tabular-nums text-slate-800">{money(capitalPending)}</p></div>
                                        <div><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Pago del mes</p><p className={`mt-0.5 font-black tabular-nums ${currentPending > 0.009 ? 'text-amber-600' : 'text-emerald-600'}`}>{money(currentPending)} <span className="text-[10px] text-slate-400">/ {money(currentExpected)}</span></p></div>
                                        <div><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Progreso</p><div className="mt-1.5 flex items-center gap-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress}%` }} /></div><span className="text-xs font-black text-slate-600">{progress.toFixed(0)}%</span></div></div>
                                    </div>

                                    <div className="flex items-center gap-2 lg:flex-col lg:items-end">
                                        <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${overdue ? 'bg-rose-50 text-rose-600' : currentPending > 0.009 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                                            {overdue ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                                            {overdue ? 'Vencido' : currentPending > 0.009 ? 'Pendiente' : 'Al día'}
                                        </span>
                                        {nextPending && <span className="text-[10px] font-medium text-slate-400">Siguiente: {new Date(nextPending.due_date).toLocaleDateString('es-EC', { day: '2-digit', month: 'short' })}</span>}
                                        <div className="flex items-center gap-1">
                                            <button onClick={() => member && onSelectMember(member.id)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50">Cobrar <ArrowRight className="ml-0.5 inline h-3 w-3" /></button>
                                            <button onClick={() => onRestructure(loan)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Reestructurar préstamo"><RefreshCw className="h-3.5 w-3.5" /></button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
