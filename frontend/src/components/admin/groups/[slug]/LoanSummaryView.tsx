import { roundMoney } from '@/utils/money';
import React, { useMemo } from 'react';
import { AlertTriangle, ArrowRight, BadgeDollarSign, CalendarDays, CheckCircle2, CircleDollarSign, Landmark, RefreshCw, Trash2, TrendingUp, Users } from 'lucide-react';
import { Fee } from '@/app/admin/groups/[slug]/types';
import { computeLoanSplit } from '@/utils/financialUtils';
import { formatMemberName } from '@/lib/memberName';

interface LoanSummaryViewProps {
    loans: any[];
    fees: Fee[];
    members: any[];
    currentTime: Date;
    onSelectMember: (memberId: string) => void;
    onRestructure: (loan: any) => void;
    onDelete?: (loan: { id: string; memberName: string; amount: number }) => void;
}

const money = (value: number) => `$${value.toFixed(2)}`;
const round2 = (value: number) => roundMoney(value);
const loanIdOf = (fee: Fee): string | undefined => (fee as any).loan_id || fee.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1] || undefined;
const loanChargeTypes = new Set(['loan_capital', 'loan_interest', 'loan_payment']);
const capitalChargeTypes = new Set(['loan_capital', 'loan_payment']);

/** Un préstamo con dinero cobrado no se borra (el backend lo rechaza: arrastraría los pagos); se usa Reestructurar. */
export function loanHasPayments(loanId: string, fees: Fee[]): boolean {
    return fees.some(fee => loanIdOf(fee) === loanId && (Number(fee.paid_amount || 0) > 0 || (fee.vouchers || []).length > 0));
}

function ecuadorParts(date: Date) {
    const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' });
    const parts = format.formatToParts(date);
    const get = (type: string) => parts.find(part => part.type === type)?.value || '';
    return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')) };
}

function periodOf(date: Date) {
    const { year, month } = ecuadorParts(date);
    return `${year}-${String(month).padStart(2, '0')}`;
}

function dateKey(date: Date) {
    const { year, month, day } = ecuadorParts(date);
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function displayDate(value: string) {
    return new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Guayaquil' }).format(new Date(value));
}

function netPaid(fee: Fee) {
    return Math.max(0, Number(fee.paid_amount || 0) - Number(fee.fine_amount || 0));
}

function pendingOf(fee: Fee) {
    return Math.max(0, Number(fee.amount || 0) - netPaid(fee));
}

function amountPaidInPeriod(fees: Fee[], period: string) {
    const seen = new Set<string>();
    return fees.reduce((sum, fee) => sum + (fee.vouchers || []).reduce((voucherSum: number, voucher: any) => {
        const allocationId = voucher.allocation_id || `${fee.id}:${voucher.id || voucher.date}:${voucher.amount}`;
        if (seen.has(allocationId) || periodOf(new Date(voucher.date)) !== period) return voucherSum;
        seen.add(allocationId);
        return voucherSum + Math.max(0, Number(voucher.amount || 0) - Number(voucher.fine_amount || 0));
    }, 0), 0);
}

/** Portada operativa: capital real, cobertura de la cuota vigente y seguimiento de cobros. */
export default function LoanSummaryView({ loans, fees, members, currentTime, onSelectMember, onRestructure, onDelete }: LoanSummaryViewProps) {
    const currentPeriod = periodOf(currentTime);
    const currentDay = dateKey(currentTime);

    const data = useMemo(() => {
        const activeLoans = loans.filter(loan => ['active', 'approved'].includes(loan.status));
        const paidThisMonth = amountPaidInPeriod(fees.filter(fee => loanChargeTypes.has(fee.type)), currentPeriod);

        const rows = activeLoans.map(loan => {
            const loanFees = fees.filter(fee => loanIdOf(fee) === loan.id && loanChargeTypes.has(fee.type));
            const split = computeLoanSplit(loan);
            const member = members.find(item => item.id === loan.user_id || item.user_id === loan.user_id);
            const isSuspended = member?.status === 'suspended';
            const memberName = member ? formatMemberName(member) || 'Miembro no disponible' : 'Miembro no disponible';

            let capitalPending = 0;
            let paidCapital = 0;
            let currentExpected = 0;
            let currentCovered = 0;

            loanFees.forEach(fee => {
                const amount = Number(fee.amount || 0);
                const paid = netPaid(fee);
                const legacy = fee.type === 'loan_payment';
                const capitalBase = fee.type === 'loan_capital' ? amount : legacy ? Math.min(amount, split.capitalPerMonth) : 0;
                // La aplicación de capital de cuotas históricas coincide con la regla que
                // usa backend al consolidar o condonar intereses de préstamos antiguos.
                const capitalPaid = fee.type === 'loan_capital' ? Math.min(capitalBase, paid) : legacy ? Math.min(capitalBase, paid) : 0;
                capitalPending += Math.max(0, capitalBase - capitalPaid);
                paidCapital += capitalPaid;

                if (fee.period === currentPeriod) {
                    currentExpected += amount;
                    currentCovered += Math.min(amount, paid);
                }
            });

            const installments = loanFees.filter(fee => capitalChargeTypes.has(fee.type));
            const installmentsPaid = installments.filter(fee => fee.status === 'paid').length;
            const pastDue = loanFees.filter(fee => pendingOf(fee) > 0.009 && dateKey(new Date(fee.due_date)) < currentDay)
                .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())[0];
            const nextDue = loanFees.filter(fee => pendingOf(fee) > 0.009 && dateKey(new Date(fee.due_date)) >= currentDay)
                .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())[0];
            const originalCapital = Number(loan.original_amount ?? loan.amount ?? 0);

            return {
                loan, loanFees, member, memberName, isSuspended, capitalPending: round2(capitalPending),
                paidCapital: round2(paidCapital), originalCapital, currentExpected: round2(currentExpected), currentCovered: round2(currentCovered),
                installmentsPaid, installmentsTotal: installments.length, pastDue, nextDue, hasPayments: loanHasPayments(loan.id, loanFees),
            };
        });

        // Un socio suspendido puede tener varios préstamos. La regularización se calcula
        // una sola vez sobre TODO su capital pendiente, para no duplicar el mínimo mensual.
        const suspendedRowsByMember = new Map<string, typeof rows>();
        rows.filter(row => row.isSuspended).forEach(row => {
            const key = row.member?.id || row.loan.user_id;
            suspendedRowsByMember.set(key, [...(suspendedRowsByMember.get(key) || []), row]);
        });
        const regularizationByLoanId = new Map<string, { minimum: number; paid: number; total: number; owner: boolean }>();
        suspendedRowsByMember.forEach(memberRows => {
            const total = round2(memberRows.reduce((sum, row) => sum + row.capitalPending, 0));
            const monthsIncludingCurrent = Math.max(1, 13 - ecuadorParts(currentTime).month);
            const minimum = round2(total / monthsIncludingCurrent);
            const paid = round2(amountPaidInPeriod(memberRows.flatMap(row => row.loanFees.filter(fee => fee.type === 'loan_capital')), currentPeriod));
            memberRows.forEach((row, index) => regularizationByLoanId.set(row.loan.id, { minimum, paid, total, owner: index === 0 }));
        });

        const finalRows = rows.map(row => {
            const regularization = regularizationByLoanId.get(row.loan.id);
            const isRegularizationOwner = !!regularization?.owner;
            const scheduled = isRegularizationOwner
                ? { expected: regularization.minimum, covered: Math.min(regularization.paid, regularization.minimum) }
                : row.isSuspended ? { expected: 0, covered: 0 }
                : { expected: row.currentExpected, covered: row.currentCovered };
            const dueAmount = Math.max(0, scheduled.expected - scheduled.covered);
            const progress = row.originalCapital > 0 ? Math.min(100, Math.max(0, (row.paidCapital / row.originalCapital) * 100)) : 0;
            const needsFollowUp = row.isSuspended || !!row.pastDue;
            return { ...row, regularization, isRegularizationOwner, scheduled, dueAmount, progress, needsFollowUp };
        }).sort((a, b) => Number(b.needsFollowUp) - Number(a.needsFollowUp) || b.capitalPending - a.capitalPending);

        const capitalActive = finalRows.reduce((sum, row) => sum + row.capitalPending, 0);
        const plannedThisMonth = finalRows.reduce((sum, row) => sum + row.scheduled.expected, 0);
        const pendingThisMonth = finalRows.reduce((sum, row) => sum + row.dueAmount, 0);
        const overdueCount = finalRows.filter(row => !!row.pastDue && !row.isSuspended).length;
        const suspendedCount = new Set(finalRows.filter(row => row.isSuspended).map(row => row.member?.id || row.loan.user_id)).size;
        return { rows: finalRows, capitalActive, plannedThisMonth, pendingThisMonth, paidThisMonth, overdueCount, suspendedCount };
    }, [loans, fees, members, currentPeriod, currentDay, currentTime]);

    const attentionCount = data.overdueCount + data.suspendedCount;
    const metricCards = [
        { label: 'Capital activo', value: money(data.capitalActive), hint: `${data.rows.length} préstamo${data.rows.length === 1 ? '' : 's'} activo${data.rows.length === 1 ? '' : 's'}`, icon: Landmark, tone: 'emerald' },
        { label: 'Cobrado este mes', value: money(data.paidThisMonth), hint: 'Capital e interés, sin multas', icon: TrendingUp, tone: 'sky' },
        { label: 'Pendiente del mes', value: money(data.pendingThisMonth), hint: `Plan del mes: ${money(data.plannedThisMonth)}`, icon: CircleDollarSign, tone: 'amber' },
        { label: 'Requieren seguimiento', value: String(attentionCount), hint: attentionCount === 0 ? 'Sin cobros atrasados' : `${data.overdueCount} atrasado${data.overdueCount === 1 ? '' : 's'} · ${data.suspendedCount} suspendido${data.suspendedCount === 1 ? '' : 's'}`, icon: AlertTriangle, tone: 'rose' },
    ] as const;

    return <div className="space-y-6">
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">{metricCards.map(card => <MetricCard key={card.label} {...card} />)}</div>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div><h3 className="font-black text-slate-800">Préstamos activos</h3><p className="mt-0.5 text-xs font-medium text-slate-400">Capital pendiente, cobertura del período y seguimiento de cada préstamo.</p></div>
                <div className="inline-flex items-center gap-2 self-start rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600"><CalendarDays className="h-4 w-4 text-emerald-600" />{currentTime.toLocaleDateString('es-EC', { month: 'long', year: 'numeric', timeZone: 'America/Guayaquil' })}</div>
            </div>
            {data.rows.length === 0 ? <div className="py-16 text-center"><BadgeDollarSign className="mx-auto h-10 w-10 text-slate-200" /><p className="mt-3 font-bold text-slate-400">No hay préstamos activos.</p></div>
                : <div className="divide-y divide-slate-100">{data.rows.map(row => <LoanRow key={row.loan.id} row={row} currentPeriod={currentPeriod} onSelectMember={onSelectMember} onRestructure={onRestructure} onDelete={onDelete} />)}</div>}
        </div>
    </div>;
}

function MetricCard({ label, value, hint, icon: Icon, tone }: { label: string; value: string; hint: string; icon: any; tone: 'emerald' | 'sky' | 'amber' | 'rose' }) {
    const tones = { emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100', sky: 'bg-sky-50 text-sky-600 border-sky-100', amber: 'bg-amber-50 text-amber-600 border-amber-100', rose: 'bg-rose-50 text-rose-600 border-rose-100' }[tone];
    return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</p><p className="mt-2 text-xl font-black tabular-nums text-slate-800">{value}</p><p className="mt-1 text-[11px] font-bold text-slate-400">{hint}</p></div><div className={`rounded-xl border p-2.5 ${tones}`}><Icon className="h-4 w-4" /></div></div></div>;
}

function LoanRow({ row, currentPeriod, onSelectMember, onRestructure, onDelete }: { row: any; currentPeriod: string; onSelectMember: (memberId: string) => void; onRestructure: (loan: any) => void; onDelete?: LoanSummaryViewProps['onDelete'] }) {
    const state = row.isSuspended ? 'regularization' : row.pastDue ? 'overdue' : row.dueAmount > 0.009 ? 'pending' : 'current';
    const stateStyles = { regularization: 'bg-violet-50 text-violet-700', overdue: 'bg-rose-50 text-rose-600', pending: 'bg-amber-50 text-amber-700', current: 'bg-emerald-50 text-emerald-700' }[state];
    const stateLabels = { regularization: 'Regularización', overdue: 'Cobro atrasado', pending: 'Pendiente', current: 'Al día' }[state];
    const coverageLabel = row.isRegularizationOwner ? 'Regularización' : 'Cuota del mes';
    const hasScheduledAmount = row.scheduled.expected > 0.009;
    const dueText = row.isSuspended && row.isRegularizationOwner
        ? `Mínimo ${currentPeriod}: ${money(row.regularization.minimum)}`
        : row.pastDue ? `Desde: ${displayDate(row.pastDue.due_date)}`
        : row.nextDue ? `${row.dueAmount > 0.009 ? 'Vence' : 'Próxima'}: ${displayDate(row.nextDue.due_date)}`
        : 'Sin cuotas pendientes';

    return <div className={`p-4 transition-colors hover:bg-slate-50/70 ${state === 'overdue' ? 'border-l-4 border-l-rose-500' : state === 'regularization' ? 'border-l-4 border-l-violet-500' : ''}`}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
            <button onClick={() => row.member && onSelectMember(row.member.id)} className="min-w-0 flex-1 text-left group"><div className="flex items-center gap-3"><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${state === 'overdue' ? 'bg-rose-50 text-rose-600' : state === 'regularization' ? 'bg-violet-50 text-violet-600' : 'bg-emerald-50 text-emerald-600'}`}><Users className="h-4 w-4" /></div><div className="min-w-0"><p className="truncate font-bold text-slate-800 group-hover:text-emerald-700">{row.memberName}</p><p className="text-xs font-medium text-slate-400">Préstamo inicial: {money(Number(row.loan.original_amount ?? row.loan.amount ?? 0))} · {Number(row.loan.interest_rate || 0).toFixed(1)}% mensual</p></div></div></button>
            <div className="grid grid-cols-2 gap-x-7 gap-y-2 text-sm sm:grid-cols-3 lg:min-w-[460px]">
                <div><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Capital pendiente</p><p className="mt-0.5 font-black tabular-nums text-slate-800">{money(row.capitalPending)}</p></div>
                <div><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">{coverageLabel}</p>{hasScheduledAmount ? <p className={`mt-0.5 font-black tabular-nums ${row.dueAmount > 0.009 ? 'text-amber-600' : 'text-emerald-600'}`}>{money(row.scheduled.covered)} <span className="text-[10px] text-slate-400">/ {money(row.scheduled.expected)}</span></p> : <p className="mt-0.5 text-xs font-bold text-slate-400">Sin cuota programada</p>}<p className="text-[10px] font-medium text-slate-400">Cubierto / programado</p></div>
                <div><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Progreso de capital</p><div className="mt-1.5 flex items-center gap-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${row.progress}%` }} /></div><span className="text-xs font-black text-slate-600">{row.progress.toFixed(0)}%</span></div><p className="mt-1 text-[10px] font-bold text-slate-400">Cuotas: {row.installmentsPaid}/{row.installmentsTotal}</p></div>
            </div>
            <div className="flex items-center gap-2 lg:flex-col lg:items-end"><span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${stateStyles}`}>{state === 'overdue' ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}{stateLabels}</span><span className="text-[10px] font-medium text-slate-400">{dueText}</span><div className="flex items-center gap-1"><button onClick={() => row.member && onSelectMember(row.member.id)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50">Cobrar <ArrowRight className="ml-0.5 inline h-3 w-3" /></button><button onClick={() => onRestructure(row.loan)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Reestructurar préstamo"><RefreshCw className="h-3.5 w-3.5" /></button>{onDelete && !row.hasPayments && <button onClick={() => onDelete({ id: row.loan.id, memberName: row.memberName, amount: Number(row.loan.original_amount ?? row.loan.amount ?? 0) })} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Eliminar préstamo (sin pagos)" aria-label="Eliminar préstamo"><Trash2 className="h-3.5 w-3.5" /></button>}</div></div>
        </div>
    </div>;
}
