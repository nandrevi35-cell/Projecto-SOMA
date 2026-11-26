import MobileDisclosure from '@/components/ui/MobileDisclosure';
import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowDownRight, ArrowLeft, ArrowUpRight, Banknote, CalendarDays, CheckCircle2, ChevronDown, CreditCard, FileText, Gift, Landmark, Mail, Phone, PiggyBank, ReceiptText, Scale, ShieldCheck, Sparkles, UserRound, Wallet, type LucideIcon } from 'lucide-react';
import { Member } from '@/app/admin/groups/[slug]/types';
import { formatMemberName } from '@/lib/memberName';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';
import { MemberReportData, ReportCharge, ReportConcept, conceptForReport, summarizeMemberReport } from '@/lib/memberReport';
import { memberFinancialOverview, type MemberCloseoutSnapshot, type MemberDistributionSnapshot } from '@/lib/memberFinancialOverview';
import MemberFineDetailModal, { FineSelection } from './MemberFineDetailModal';
import { chargeName, legacyFineOrigin, periodName } from '@/lib/fineHistory';

const money = (value: number | string | null | undefined) => new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(Number(value) || 0);
const date = (value: string | null | undefined) => {
    if (!value) return 'Sin fecha registrada';
    const day = value.slice(0, 10);
    // Los vencimientos y fechas de comprobante son fechas contables de PostgreSQL
    // (timestamp sin zona); conservar su día evita desplazarlo por el huso del navegador.
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
        const [year, month, number] = day.split('-');
        return `${number}/${month}/${year}`;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? day : new Intl.DateTimeFormat('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(parsed);
};
const conceptLabels: Record<ReportConcept, string> = {
    fee: 'Cuotas de ahorro', agasajo: 'Agasajo', admin: 'Administración', loan: 'Cuotas de préstamos', fine: 'Multas', extra: 'Otros cargos',
};
const chargeLabels: Record<string, string> = {
    fee: 'Cuota de ahorro', agasajo: 'Agasajo', adminFee: 'Administración', admin_fee: 'Administración',
    loan_capital: 'Capital de préstamo', loan_interest: 'Interés de préstamo', loan_payment: 'Cuota de préstamo', fine: 'Multa', extra_activity: 'Actividad adicional', extra_savings: 'Ahorro extra',
};
const emptyReport: MemberReportData = { charges: [], payments: [], transfers: [], loans: [] };
const conceptIcons: Record<ReportConcept, LucideIcon> = { fee: PiggyBank, agasajo: Gift, admin: ShieldCheck, loan: Landmark, fine: Scale, extra: ReceiptText };
const conceptTones: Record<ReportConcept, { icon: string; bar: string }> = {
    fee: { icon: 'bg-emerald-50 text-emerald-700', bar: 'bg-emerald-500' },
    agasajo: { icon: 'bg-fuchsia-50 text-fuchsia-700', bar: 'bg-fuchsia-500' },
    admin: { icon: 'bg-sky-50 text-sky-700', bar: 'bg-sky-500' },
    loan: { icon: 'bg-indigo-50 text-indigo-700', bar: 'bg-indigo-500' },
    fine: { icon: 'bg-rose-50 text-rose-700', bar: 'bg-rose-500' },
    extra: { icon: 'bg-slate-100 text-slate-700', bar: 'bg-slate-500' },
};
type DetailView = 'movements' | 'loans' | 'fines';
type ConceptFilter = 'all' | ReportConcept;

function StatCard({ icon: Icon, label, value, detail, tone }: { icon: LucideIcon; label: string; value: string; detail: string; tone: 'green' | 'amber' | 'navy' | 'blue' }) {
    const colors = { green: 'bg-emerald-50 text-emerald-700 border-emerald-100', amber: 'bg-amber-50 text-amber-700 border-amber-100', navy: 'bg-slate-100 text-slate-700 border-slate-200', blue: 'bg-sky-50 text-sky-700 border-sky-100' };
    return <div className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center justify-between gap-3"><span className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">{label}</span><span className={`flex h-10 w-10 items-center justify-center rounded-xl border ${colors[tone]}`}><Icon className="h-5 w-5" aria-hidden="true" /></span></div>
        <p className="mt-4 text-2xl font-black tracking-tight text-slate-900 sm:text-[28px]">{value}</p>
        <p className="mt-1 text-xs font-medium text-slate-500">{detail}</p>
    </div>;
}

export default function MemberReportPanel({ groupId, member, cycleYear, groupConfig, onBack }: { groupId: string; member: Member; cycleYear?: number; groupConfig?: Record<string, unknown> | null; onBack?: () => void }) {
    const [report, setReport] = useState<MemberReportData>(emptyReport);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [view, setView] = useState<DetailView>('movements');
    const [filter, setFilter] = useState<ConceptFilter>('all');
    const [showAll, setShowAll] = useState(false);
    const [selectedFine, setSelectedFine] = useState<FineSelection | null>(null);
    const [distribution, setDistribution] = useState<MemberDistributionSnapshot | null>(null);
    const [closeout, setCloseout] = useState<MemberCloseoutSnapshot | null>(null);
    const [interestLoading, setInterestLoading] = useState(Boolean(cycleYear));
    useEffect(() => {
        const controller = new AbortController();
        fetch(`/api/admin/charges/group/${encodeURIComponent(groupId)}/member/${encodeURIComponent(member.id)}/report`, { signal: controller.signal })
            .then(async response => {
                if (!response.ok) throw new Error('No se pudo cargar la ficha');
                return response.json() as Promise<MemberReportData>;
            })
            .then(data => setReport(data))
            .catch(() => { if (!controller.signal.aborted) setError(true); })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [groupId, member.id]);
    useEffect(() => {
        if (!cycleYear) return;
        const controller = new AbortController();
        const base = `/api/admin/charges/group/${encodeURIComponent(groupId)}`;
        const load = async <T,>(path: string): Promise<T> => {
            const response = await fetch(`${base}/${path}/${cycleYear}`, { signal: controller.signal, cache: 'no-store' });
            if (!response.ok) throw new Error('No se pudo cargar el reparto');
            return response.json() as Promise<T>;
        };
        Promise.allSettled([
            load<MemberDistributionSnapshot>('distribution'),
            load<MemberCloseoutSnapshot>('closeout'),
        ]).then(([distributionResult, closeoutResult]) => {
            if (controller.signal.aborted) return;
            setDistribution(distributionResult.status === 'fulfilled' ? distributionResult.value : null);
            setCloseout(closeoutResult.status === 'fulfilled' ? closeoutResult.value : null);
            setInterestLoading(false);
        });
        return () => controller.abort();
    }, [groupId, cycleYear]);
    const summary = useMemo(() => summarizeMemberReport(report), [report]);
    const finances = useMemo(() => memberFinancialOverview(report, member.id, distribution, closeout), [report, member.id, distribution, closeout]);
    const paymentsByCharge = useMemo(() => {
        const grouped = new Map<string, MemberReportData['payments']>();
        for (const payment of report.payments) grouped.set(payment.charge_id, [...(grouped.get(payment.charge_id) || []), payment]);
        return grouped;
    }, [report.payments]);
    const transfersByCharge = useMemo(() => {
        const grouped = new Map<string, MemberReportData['transfers']>();
        for (const transfer of report.transfers) grouped.set(transfer.charge_id, [...(grouped.get(transfer.charge_id) || []), transfer]);
        return grouped;
    }, [report.transfers]);
    const pendingTotal = Object.values(summary.concepts).reduce((sum, item) => sum + item.pending, 0);
    const appliedTotal = Object.values(summary.concepts).reduce((sum, item) => sum + item.applied, 0);
    const selectedCharges = report.charges.filter(charge => filter === 'all' || conceptForReport(charge.type) === filter);
    const visibleCharges = showAll ? selectedCharges : selectedCharges.slice(0, 8);
    const attachedFines = report.payments.filter(payment => Number(payment.fine_amount) > 0 && report.charges.find(charge => charge.id === payment.charge_id)?.type !== 'fine');
    const transferredFines = report.transfers.filter(transfer => Number(transfer.fine_amount) > 0 && report.charges.find(charge => charge.id === transfer.charge_id)?.type !== 'fine');
    const fineCharges = report.charges.filter(charge => conceptForReport(charge.type) === 'fine');
    const openSection = (nextView: DetailView, nextFilter: ConceptFilter = 'all') => {
        setView(nextView);
        setFilter(nextFilter);
        setShowAll(false);
        document.getElementById('member-report-detail')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    };

    const chargeRow = (charge: ReportCharge) => {
        const kind = conceptForReport(charge.type);
        const Icon = conceptIcons[kind];
        const paidBase = Math.min(Number(charge.amount) || 0, Math.max(0, (Number(charge.paid_amount) || 0) - (charge.type === 'fine' ? 0 : (Number(charge.fine_amount) || 0))));
        const pending = Math.max(0, (Number(charge.amount) || 0) - paidBase);
        const payments = paymentsByCharge.get(charge.id) || [];
        const transfers = transfersByCharge.get(charge.id) || [];
        return <details key={charge.id} className="group rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow open:shadow-md">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-4 p-4 marker:hidden sm:flex-nowrap sm:px-5 [&::-webkit-details-marker]:hidden">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${kind === 'fine' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1"><span className="block font-bold text-slate-900">{chargeLabels[charge.type] || charge.type}</span><span className="mt-0.5 block text-xs text-slate-500">{charge.period ? `${charge.period} · ` : ''}Vence {date(charge.due_date)}</span></span>
                <span className="ml-auto flex items-center gap-3 sm:ml-0"><span className="text-right"><span className="block text-sm font-black text-slate-900">{money(charge.amount)}</span><span className={`mt-0.5 block text-xs font-bold ${pending > 0.005 ? 'text-amber-700' : 'text-emerald-700'}`}>{pending > 0.005 ? `${money(pending)} pendiente` : 'Saldado'}</span></span><ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" /></span>
            </summary>
            <div className="border-t border-slate-100 px-4 pb-5 pt-4 sm:px-5">
                <div className="grid gap-3 text-sm sm:grid-cols-3">
                    <div className="rounded-xl bg-slate-50 px-4 py-3"><p className="text-xs text-slate-500">Valor del cargo</p><p className="mt-1 font-bold text-slate-900">{money(charge.amount)}</p></div>
                    <div className="rounded-xl bg-emerald-50 px-4 py-3"><p className="text-xs text-emerald-700">Aplicado al cargo</p><p className="mt-1 font-bold text-emerald-800">{money(paidBase)}</p></div>
                    <div className="rounded-xl bg-amber-50 px-4 py-3"><p className="text-xs text-amber-700">Pendiente</p><p className="mt-1 font-bold text-amber-800">{money(pending)}</p></div>
                </div>
                {charge.status === 'paid' && charge.paid_at && <p className="mt-3 text-xs text-slate-500">Cargo saldado el {date(charge.paid_at)}</p>}
                {charge.notes && <p className="mt-3 text-sm text-slate-600">{charge.notes}</p>}
                {(payments.length > 0 || transfers.length > 0) && <div className="mt-4 space-y-2 border-t border-slate-100 pt-4"><h4 className="text-xs font-black uppercase tracking-wider text-slate-500">Abonos y compensaciones</h4>
                    {payments.map(payment => <div key={payment.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600"><CreditCard className="h-4 w-4 text-emerald-600" aria-hidden="true" /><span className="font-bold text-slate-800">{date(payment.paid_at)} · Comprobante: {money(payment.amount)}</span>{Number(payment.fine_amount) > 0 && <span>Incluye {money(payment.fine_amount)} de multa</span>}{payment.transaction_id && <span className="break-all">· Ref. {payment.transaction_id}</span>}</div>)}
                    {transfers.map(transfer => <div key={transfer.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800"><ArrowDownRight className="h-4 w-4" aria-hidden="true" /><span className="font-bold">{date(transfer.applied_at)} · Compensación interna: {money(transfer.amount)}</span>{Number(transfer.fine_amount) > 0 && <span>Incluye {money(transfer.fine_amount)} de multa</span>}</div>)}
                </div>}
            </div>
        </details>;
    };

    return <div className="space-y-7 pb-10">
        <header className="relative overflow-hidden rounded-[28px] bg-[#0b6755] text-white shadow-xl shadow-emerald-900/10">
            <div className="pointer-events-none absolute -right-16 -top-28 h-80 w-80 rounded-full border-[48px] border-white/5" aria-hidden="true" />
            <div className="pointer-events-none absolute bottom-0 right-1/4 h-40 w-40 rounded-full bg-[#0e9274]/40 blur-3xl" aria-hidden="true" />
            <div className="relative p-6 sm:p-8 lg:p-10">
                {onBack && <button type="button" onClick={onBack} className="mb-6 inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 text-sm font-bold text-white transition-colors hover:bg-white/20"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver a Miembros</button>}
                <div className="flex flex-wrap items-start gap-5 sm:gap-6">
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/15 text-xl font-black shadow-inner sm:h-20 sm:w-20 sm:text-2xl" aria-hidden="true">{member.first_name?.[0]}{member.last_name?.[0]}</div>
                    <div className="min-w-0 flex-1">
                        <p className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-[0.18em] text-emerald-100"><Sparkles className="h-4 w-4" aria-hidden="true" /> Perfil de socio</p>
                        <h1 className="break-words text-2xl font-black tracking-tight sm:text-4xl">{formatMemberName(member)}</h1>
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-white px-3 py-1.5"><MemberStatusBadge status={member.status} isActive={member.is_active} /></span>
                            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold"><CalendarDays className="h-4 w-4" aria-hidden="true" /> Desde {date(member.joined_at)}</span>
                            {member.family_head_id && <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold">Familia: {member.family_head_name || 'Dependiente'}</span>}
                        </div>
                    </div>
                </div>
                <div className="mt-5 text-slate-900 sm:text-inherit"><MobileDisclosure title="Datos de contacto"><div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4 [&_.text-emerald-100]:text-slate-500 sm:[&_.text-emerald-100]:text-emerald-100">
                    <div className="flex min-w-0 items-center gap-3"><UserRound className="h-4 w-4 shrink-0 text-emerald-600 sm:text-emerald-200" aria-hidden="true" /><span><span className="block text-xs text-emerald-100">Cédula</span><span className="font-semibold">{member.cedula || 'Sin registrar'}</span></span></div>
                    <div className="flex min-w-0 items-center gap-3"><CalendarDays className="h-4 w-4 shrink-0 text-emerald-600 sm:text-emerald-200" aria-hidden="true" /><span><span className="block text-xs text-emerald-100">Nacimiento</span><span className="font-semibold">{date(member.fecha_nacimiento)}</span></span></div>
                    <div className="flex min-w-0 items-center gap-3"><Mail className="h-4 w-4 shrink-0 text-emerald-600 sm:text-emerald-200" aria-hidden="true" /><span className="min-w-0"><span className="block text-xs text-emerald-100">Correo</span><span className="break-all font-semibold">{member.email || 'Sin registrar'}</span></span></div>
                    <div className="flex min-w-0 items-center gap-3"><Phone className="h-4 w-4 shrink-0 text-emerald-600 sm:text-emerald-200" aria-hidden="true" /><span><span className="block text-xs text-emerald-100">Teléfono</span><span className="font-semibold">{member.telefono || 'Sin registrar'}</span></span></div>
                </div>
                </MobileDisclosure></div>
                {member.status === 'suspended' && <p className="mt-5 rounded-xl border border-rose-200/30 bg-rose-950/20 px-4 py-3 text-sm text-rose-50">Suspendido desde {date(member.suspended_at)}{member.suspended_reason ? ` · ${member.suspended_reason}` : ''}</p>}
            </div>
        </header>

        {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-8 text-slate-600">Cargando historial del socio…</div> : error ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-rose-700">No se pudo cargar el historial. Actualiza la página para intentarlo de nuevo.</div> : <>
            <section aria-labelledby="member-summary-title" className="space-y-4">
                <div><p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700">Vista general</p><h2 id="member-summary-title" className="mt-1 text-2xl font-black tracking-tight text-slate-900">Su actividad en el grupo</h2></div>
                <div className="grid gap-3 sm:grid-cols-2">
                    <StatCard icon={CheckCircle2} label="Aplicado a cargos" value={money(appliedTotal)} detail="Cuotas y demás obligaciones cubiertas" tone="green" />
                    <StatCard icon={AlertCircle} label="Por cubrir" value={money(pendingTotal)} detail="Saldo pendiente en cargos registrados" tone="amber" />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/70 px-5 py-4">
                    <div className="flex items-center gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-emerald-700"><Wallet className="h-4 w-4" aria-hidden="true" /></span><h3 className="text-sm font-black text-slate-900">Origen de los abonos</h3></div>
                    <div className="flex flex-wrap gap-x-6 gap-y-2 pl-12 text-xs sm:pl-0"><span className="text-slate-600">Comprobantes asignados <strong className="ml-1 text-sm text-slate-900">{money(summary.cash)}</strong></span><span className="text-slate-600">Compensaciones internas <strong className="ml-1 text-sm text-slate-900">{money(summary.internalTransfers)}</strong></span></div>
                </div>
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
                    {(['fee', 'agasajo', 'admin', 'loan', 'fine'] as ReportConcept[]).map(key => {
                        const Icon = conceptIcons[key];
                        const tone = conceptTones[key];
                        const value = key === 'fine' ? summary.finesPaid : summary.concepts[key].applied;
                        const total = key === 'fine' ? summary.finesRegistered : summary.concepts[key].billed;
                        const pending = summary.concepts[key].pending;
                        const progress = total > 0 ? Math.min(100, Math.round(value / total * 100)) : 0;
                        return <button key={key} type="button" onClick={() => openSection(key === 'fine' ? 'fines' : key === 'loan' ? 'loans' : 'movements', key)} className="group rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
                            <div className="flex items-center justify-between"><span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tone.icon}`}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span><ArrowUpRight className="h-4 w-4 text-slate-300 transition-colors group-hover:text-emerald-700" aria-hidden="true" /></div>
                            <p className="mt-4 text-xs font-bold text-slate-500">{conceptLabels[key]}</p><p className="mt-1 text-lg font-black text-slate-900">{money(value)}</p>
                            <p className="mt-1 text-xs text-slate-500">{key === 'fine' ? `${money(pending)} pendiente en cargos de multa` : `${money(pending)} pendiente`}</p>
                            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${progress}%` }} /></div>
                        </button>;
                    })}
                </div>
            </section>

            <section aria-labelledby="member-loan-interest-title" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div><p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700">Préstamos e intereses · {cycleYear || 'ciclo actual'}</p><h2 id="member-loan-interest-title" className="mt-1 text-2xl font-black tracking-tight text-slate-900">Lo que pidió, generó y recibirá</h2></div>
                    <button type="button" onClick={() => openSection('loans')} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-emerald-800 shadow-sm hover:border-emerald-300 hover:bg-emerald-50">Ver préstamos <ArrowUpRight className="h-4 w-4" aria-hidden="true" /></button>
                </div>
                <div className="grid gap-3 lg:grid-cols-3">
                    <div className="rounded-[22px] border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-5 shadow-sm sm:p-6">
                        <div className="flex items-center justify-between"><p className="text-xs font-black uppercase tracking-[0.12em] text-sky-800">Capital de préstamos</p><span className="rounded-xl bg-white p-2 text-sky-700"><Landmark className="h-5 w-5" aria-hidden="true" /></span></div>
                        <p className="mt-5 text-3xl font-black tracking-tight text-slate-900">{money(finances.principal)}</p>
                        <p className="mt-2 text-xs font-semibold text-slate-600">{finances.loanCount} préstamos registrados</p>
                        <p className="mt-4 border-t border-sky-100 pt-3 text-xs text-slate-500">Capital original acumulado; no es deuda pendiente.</p>
                    </div>
                    <div className="rounded-[22px] border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-5 shadow-sm sm:p-6">
                        <div className="flex items-center justify-between"><p className="text-xs font-black uppercase tracking-[0.12em] text-indigo-800">Interés de sus préstamos</p><span className="rounded-xl bg-white p-2 text-indigo-700"><Banknote className="h-5 w-5" aria-hidden="true" /></span></div>
                        <p className="mt-5 text-3xl font-black tracking-tight text-slate-900">{interestLoading ? '…' : finances.interestCollected == null ? 'No disponible' : money(finances.interestCollected)}</p>
                        <p className="mt-2 text-xs font-semibold text-slate-600">Cubierto durante el ciclo</p>
                        {finances.interestPending != null && <p className="mt-4 border-t border-indigo-100 pt-3 text-xs text-slate-600">Aún por cobrar: <strong className="text-slate-900">{money(finances.interestPending)}</strong></p>}
                    </div>
                    <div className="rounded-[22px] border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-5 shadow-sm sm:p-6">
                        <div className="flex items-center justify-between"><p className="text-xs font-black uppercase tracking-[0.12em] text-emerald-800">{finances.interestApproved == null ? 'Interés proyectado a recibir' : 'Interés aprobado en cierre'}</p><span className="rounded-xl bg-white p-2 text-emerald-700"><Wallet className="h-5 w-5" aria-hidden="true" /></span></div>
                        <p className="mt-5 text-3xl font-black tracking-tight text-slate-900">{interestLoading ? '…' : finances.interestApproved != null ? money(finances.interestApproved) : finances.interestProjected != null ? money(finances.interestProjected) : 'No disponible'}</p>
                        {finances.interestApproved != null ? <div className="mt-3 space-y-1 border-t border-emerald-100 pt-3 text-xs text-slate-600"><p>Ya entregado: <strong className="text-slate-900">{money(finances.interestReceived)}</strong></p><p>Por entregar: <strong className="text-slate-900">{money(finances.interestToReceive)}</strong></p></div> : <><p className="mt-2 text-xs font-semibold text-slate-600">Estimación con interés cobrado y pendiente</p>{finances.interestOnCollected != null && <p className="mt-4 border-t border-emerald-100 pt-3 text-xs text-slate-600">Con lo cobrado hoy: <strong className="text-slate-900">{money(finances.interestOnCollected)}</strong></p>}</>}
                    </div>
                </div>
            </section>

            <section id="member-report-detail" aria-label="Detalle del socio" className="scroll-mt-6 overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-200 px-5 pt-5 sm:px-7 sm:pt-7">
                    <p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700">Historial detallado</p><h2 className="mt-1 text-xl font-black text-slate-900 sm:text-2xl">Consulta sus registros</h2>
                    <div role="tablist" aria-label="Secciones del historial" className="mt-5 grid grid-cols-3 gap-1 sm:flex">
                        {([['movements', 'Movimientos', ReceiptText], ['loans', 'Préstamos', Landmark], ['fines', 'Multas', Scale]] as const).map(([key, label, Icon]) => <button key={key} id={`member-report-tab-${key}`} type="button" role="tab" aria-selected={view === key} aria-controls={`member-report-panel-${key}`} onClick={() => { setView(key); setShowAll(false); }} className={`inline-flex min-h-12 min-w-0 flex-col justify-center items-center gap-1 border-b-[3px] px-1 py-2 text-[13px] font-bold transition-colors sm:flex-row sm:gap-2 sm:px-4 sm:text-sm ${view === key ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}><Icon className="h-4 w-4" aria-hidden="true" />{label}</button>)}
                    </div>
                </div>
                {view === 'movements' && <div id="member-report-panel-movements" role="tabpanel" aria-labelledby="member-report-tab-movements" className="space-y-5 p-5 sm:p-7">
                    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-black text-slate-900">Cargos y abonos</h3><span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600">{selectedCharges.length} registros</span></div>
                    <div className="flex flex-wrap gap-2" aria-label="Filtrar movimientos por rubro">
                        {(['all', 'fee', 'agasajo', 'admin', 'loan', 'fine', 'extra'] as ConceptFilter[]).filter(key => key === 'all' || summary.concepts[key].count > 0).map(key => <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setShowAll(false); }} className={`min-h-11 rounded-full border px-3 py-1.5 text-xs font-bold transition sm:min-h-0-colors ${filter === key ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-800'}`}>{key === 'all' ? 'Todos' : conceptLabels[key]}</button>)}
                    </div>
                    {visibleCharges.length ? <div className="space-y-2">{visibleCharges.map(chargeRow)}</div> : <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 py-10 text-center"><FileText className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" /><p className="mt-3 font-semibold text-slate-600">No hay cargos en este rubro.</p></div>}
                    {!showAll && selectedCharges.length > 8 && <button type="button" onClick={() => setShowAll(true)} className="flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 px-4 text-sm font-bold text-emerald-800 hover:bg-emerald-50">Mostrar los {selectedCharges.length - 8} cargos restantes</button>}
                </div>}
                {view === 'loans' && <div id="member-report-panel-loans" role="tabpanel" aria-labelledby="member-report-tab-loans" className="p-5 sm:p-7">
                    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h3 className="font-black text-slate-900">Préstamos realizados</h3><span className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700">{money(summary.concepts.loan.pending)} en cuotas pendientes</span></div>
                    {report.loans.length ? <div className="grid gap-3 md:grid-cols-2">{report.loans.map(loan => {
                        const settled = ['paid', 'completed'].includes(loan.effective_status);
                        const closed = ['cancelled', 'rejected'].includes(loan.effective_status);
                        const state = settled ? 'Saldado' : loan.effective_status === 'rejected' ? 'Rechazado' : loan.effective_status === 'cancelled' ? 'Cancelado' : loan.effective_status === 'pending' ? 'Solicitado' : 'En proceso';
                        const installments = report.charges.filter(charge => charge.loan_id === loan.id);
                        return <article key={loan.id} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
                            <div className="flex items-start justify-between gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-100 text-sky-700"><Landmark className="h-5 w-5" aria-hidden="true" /></span><span className={`rounded-full px-3 py-1 text-xs font-black ${settled ? 'bg-emerald-100 text-emerald-800' : closed ? 'bg-slate-200 text-slate-700' : 'bg-amber-100 text-amber-800'}`}>{state}</span></div>
                            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">Monto original</p><p className="mt-1 text-2xl font-black text-slate-900">{money(loan.original_amount ?? loan.amount)}</p>
                            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-sm"><div><p className="text-xs text-slate-500">Registrado</p><p className="font-bold text-slate-800">{date(loan.created_at)}</p></div><div><p className="text-xs text-slate-500">Plazo e interés</p><p className="font-bold text-slate-800">{loan.term_months} meses · {Number(loan.interest_rate)}%</p></div></div>
                            {installments.length > 0 && <p className="mt-3 text-xs text-slate-500">{installments.length} cargos de préstamo registrados</p>}{loan.notes && <p className="mt-3 text-xs text-slate-500">{loan.notes}</p>}
                        </article>;
                    })}</div> : <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 py-10 text-center"><Landmark className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" /><p className="mt-3 font-semibold text-slate-600">Este socio no tiene préstamos registrados.</p></div>}
                    {summary.concepts.loan.count > 0 && <button type="button" onClick={() => openSection('movements', 'loan')} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-50 px-4 text-sm font-bold text-emerald-800 hover:bg-emerald-100"><ReceiptText className="h-4 w-4" aria-hidden="true" /> Ver cuotas y abonos de préstamos</button>}
                </div>}
                {view === 'fines' && <div id="member-report-panel-fines" role="tabpanel" aria-labelledby="member-report-tab-fines" className="space-y-5 p-5 sm:p-7">
                    <h3 className="font-black text-slate-900">Multas por atraso</h3>
                    <div className="grid gap-3 sm:grid-cols-3"><StatCard icon={Scale} label="Multas generadas" value={money(summary.finesRegistered)} detail="Total registrado por atrasos" tone="navy" /><StatCard icon={CheckCircle2} label="Multas pagadas" value={money(summary.finesPaid)} detail="Pago o compensación registrada" tone="green" /><StatCard icon={AlertCircle} label="Por pagar" value={money(summary.concepts.fine.pending)} detail="Multas separadas de su cuota" tone="amber" /></div>
                    <div><h4 className="mb-3 text-sm font-black text-slate-800">Multas separadas al saldar la cuota</h4><div className="space-y-2">{fineCharges.map(charge => {
                        const pending = Math.max(0, Number(charge.amount) - Number(charge.paid_amount || 0));
                        const sourceType = charge.source_type || legacyFineOrigin(charge.notes)?.type;
                        const sourcePeriod = charge.source_period || legacyFineOrigin(charge.notes)?.period;
                        return <button key={charge.id} type="button" onClick={() => setSelectedFine({ kind: 'charge', charge, payments: paymentsByCharge.get(charge.id) || [], transfers: transfersByCharge.get(charge.id) || [] })} className="flex w-full items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-rose-300 hover:bg-rose-50/30 focus-visible:outline-2 focus-visible:outline-rose-600">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><Scale className="h-5 w-5" aria-hidden="true" /></span>
                            <span className="min-w-0 flex-1"><span className="block font-bold text-slate-900">{sourceType ? `Multa por ${chargeName(sourceType).toLowerCase()}` : 'Multa por atraso'} · <span className="font-black">{money(charge.amount)}</span></span><span className="mt-0.5 block text-xs text-slate-500">{sourcePeriod ? `${periodName(sourcePeriod)} · ` : ''}Registrada {date(charge.created_at)}</span></span>
                            <span className={`shrink-0 text-xs font-bold ${pending > 0.005 ? 'text-amber-700' : 'text-emerald-700'}`}>{pending > 0.005 ? `${money(pending)} pendiente` : 'Saldado'}</span><ChevronDown className="h-4 w-4 -rotate-90 text-slate-400" aria-hidden="true" />
                        </button>;
                    })}{fineCharges.length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No hay multas separadas de su cuota.</p>}</div></div>
                    {(attachedFines.length > 0 || transferredFines.length > 0) && <div><h4 className="mb-3 text-sm font-black text-slate-800">Multas pagadas con su obligación</h4><div className="space-y-2">
                        {attachedFines.map(payment => {
                            const charge = report.charges.find(item => item.id === payment.charge_id);
                            return <button key={payment.id} type="button" onClick={() => setSelectedFine({ kind: 'payment', payment, charge })} className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 px-4 py-3 text-left text-sm hover:border-emerald-300 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-600"><Banknote className="h-4 w-4 text-emerald-700" aria-hidden="true" /><span className="font-black text-slate-900">{money(payment.fine_amount)}</span><span className="flex-1 text-slate-600">{date(payment.paid_at)} · Comprobante · {chargeLabels[charge?.type || ''] || 'Cargo'}{payment.transaction_id ? ` · Ref. ${payment.transaction_id}` : ''}</span><ChevronDown className="h-4 w-4 -rotate-90 text-slate-400" aria-hidden="true" /></button>;
                        })}
                        {transferredFines.map(transfer => <button key={transfer.id} type="button" onClick={() => setSelectedFine({ kind: 'transfer', transfer, charge: report.charges.find(item => item.id === transfer.charge_id) })} className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-sky-100 bg-sky-50/50 px-4 py-3 text-left text-sm hover:border-sky-300 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-600"><ArrowDownRight className="h-4 w-4 text-sky-700" aria-hidden="true" /><span className="font-black text-slate-900">{money(transfer.fine_amount)}</span><span className="flex-1 text-slate-600">{date(transfer.applied_at)} · Compensación interna</span><ChevronDown className="h-4 w-4 -rotate-90 text-slate-400" aria-hidden="true" /></button>)}
                    </div></div>}
                </div>}
            </section>
        </>}
        <MemberFineDetailModal selection={selectedFine} memberName={formatMemberName(member)} loans={report.loans} allPayments={report.payments} groupConfig={groupConfig} onClose={() => setSelectedFine(null)} />
    </div>;
}
