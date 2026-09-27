import React, { useEffect, useMemo, useState } from 'react';
import { Member } from '@/app/admin/groups/[slug]/types';
import { formatMemberName } from '@/lib/memberName';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';
import { MemberReportData, ReportCharge, ReportConcept, conceptForReport, summarizeMemberReport } from '@/lib/memberReport';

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
    fee: 'Cuotas de ahorro', agasajo: 'Agasajo', admin: 'Administración', loan: 'Cuotas de préstamos', fine: 'Multas independientes', extra: 'Otros cargos',
};
const chargeLabels: Record<string, string> = {
    fee: 'Cuota de ahorro', agasajo: 'Agasajo', adminFee: 'Administración', admin_fee: 'Administración',
    loan_capital: 'Capital de préstamo', loan_interest: 'Interés de préstamo', loan_payment: 'Cuota de préstamo', fine: 'Multa', extra_activity: 'Actividad adicional',
};
const emptyReport: MemberReportData = { charges: [], payments: [], transfers: [], loans: [] };

export default function MemberReportPanel({ groupId, member }: { groupId: string; member: Member }) {
    const [report, setReport] = useState<MemberReportData>(emptyReport);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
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
    const summary = useMemo(() => summarizeMemberReport(report), [report]);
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

    const chargeRow = (charge: ReportCharge) => {
        const paidBase = Math.min(Number(charge.amount) || 0, Math.max(0, (Number(charge.paid_amount) || 0) - (charge.type === 'fine' ? 0 : (Number(charge.fine_amount) || 0))));
        const pending = Math.max(0, (Number(charge.amount) || 0) - paidBase);
        const payments = paymentsByCharge.get(charge.id) || [];
        const transfers = transfersByCharge.get(charge.id) || [];
        return <article key={charge.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h4 className="font-bold text-slate-900">{chargeLabels[charge.type] || charge.type}{charge.period ? ` · ${charge.period}` : ''}</h4>
                    <p className="mt-1 text-xs text-slate-500">Vence: {date(charge.due_date)}{charge.status === 'paid' && charge.paid_at ? ` · Saldado: ${date(charge.paid_at)}` : ''}</p>
                    {charge.notes && <p className="mt-1 text-xs text-slate-600">{charge.notes}</p>}
                </div>
                <div className="text-right text-sm"><p className="font-bold text-slate-900">Cargo {money(charge.amount)}</p><p className="text-emerald-700">Aplicado {money(paidBase)}</p><p className={pending > 0.005 ? 'font-semibold text-amber-700' : 'text-slate-500'}>Pendiente {money(pending)}</p></div>
            </div>
            {(payments.length > 0 || transfers.length > 0) && <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
                {payments.map(payment => <p key={payment.id} className="py-0.5">{date(payment.paid_at)} · Comprobante: {money(payment.amount)}{Number(payment.fine_amount) > 0 ? ` (incluye ${money(payment.fine_amount)} de multa)` : ''}{payment.transaction_id ? ` · Ref. ${payment.transaction_id}` : ''}</p>)}
                {transfers.map(transfer => <p key={transfer.id} className="py-0.5">{date(transfer.applied_at)} · Compensación interna: {money(transfer.amount)}{Number(transfer.fine_amount) > 0 ? ` (incluye ${money(transfer.fine_amount)} de multa)` : ''}</p>)}
            </div>}
        </article>;
    };

    return <div className="space-y-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-black text-slate-900">{formatMemberName(member)}</h1><MemberStatusBadge status={member.status} isActive={member.is_active} /></div>
            <p className="mt-1 text-sm text-slate-500">Ficha del socio · cargos y movimientos registrados en este grupo</p>
            <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div><dt className="text-slate-500">Cédula</dt><dd className="font-semibold text-slate-800">{member.cedula || 'Sin registrar'}</dd></div>
                <div><dt className="text-slate-500">Nacimiento</dt><dd className="font-semibold text-slate-800">{date(member.fecha_nacimiento)}</dd></div>
                <div><dt className="text-slate-500">Ingreso al grupo</dt><dd className="font-semibold text-slate-800">{date(member.joined_at)}</dd></div>
                <div><dt className="text-slate-500">Correo</dt><dd className="break-all font-semibold text-slate-800">{member.email || 'Sin registrar'}</dd></div>
                <div><dt className="text-slate-500">Teléfono</dt><dd className="font-semibold text-slate-800">{member.telefono || 'Sin registrar'}</dd></div>
                {member.family_head_id && <div><dt className="text-slate-500">Familia</dt><dd className="font-semibold text-slate-800">{member.family_head_name || 'Dependiente'}</dd></div>}
                {member.status === 'suspended' && <div><dt className="text-slate-500">Suspensión</dt><dd className="font-semibold text-rose-700">{date(member.suspended_at)}{member.suspended_reason ? ` · ${member.suspended_reason}` : ''}</dd></div>}
            </dl>
        </section>
        {loading ? <p className="rounded-2xl bg-white p-6 text-slate-600">Cargando historial del socio…</p> : error ? <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-700">No se pudo cargar el historial. Actualiza la página para intentarlo de nuevo.</p> : <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {(['fee', 'agasajo', 'admin'] as ReportConcept[]).map(key => <div key={key} className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-sm font-bold text-slate-600">{conceptLabels[key]}</h2><p className="mt-2 text-xl font-black text-emerald-700">{money(summary.concepts[key].applied)} aplicado</p><p className="text-sm text-amber-700">{money(summary.concepts[key].pending)} pendiente</p></div>)}
                <div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-sm font-bold text-slate-600">Préstamos</h2><p className="mt-2 text-xl font-black text-slate-900">{summary.loansActive} en proceso · {summary.loansCompleted} saldados</p><p className="text-sm text-emerald-700">{money(summary.concepts.loan.applied)} aplicado en cuotas</p><p className="text-sm text-amber-700">{money(summary.concepts.loan.pending)} en cuotas pendientes</p></div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-sm font-bold text-slate-600">Multas registradas</h2><p className="mt-2 text-xl font-black text-slate-900">{money(summary.finesRegistered)}</p><p className="text-sm text-emerald-700">{money(summary.finesPaid)} pagado · {money(summary.concepts.fine.pending)} pendiente en cargos de multa</p></div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-sm font-bold text-slate-600">Movimientos aplicados</h2><p className="mt-2 text-xl font-black text-slate-900">{money(summary.cash)} en comprobantes</p><p className="text-sm text-slate-600">{money(summary.internalTransfers)} en compensaciones internas</p></div>
            </section>
            <p className="text-xs text-slate-500">Los importes aplicados se toman de los cargos. El dinero de comprobantes y las compensaciones internas se muestran por separado. Las multas registradas incluyen multas independientes y multas ya cobradas junto a otros cargos; las multas que aún no se han registrado no aparecen aquí.</p>
            <section className="space-y-5">
                {(['fee', 'agasajo', 'admin', 'loan', 'fine', 'extra'] as ReportConcept[]).map(key => {
                    const charges = report.charges.filter(charge => conceptForReport(charge.type) === key);
                    if (!charges.length && key === 'extra') return null;
                    const attachedFines = key === 'fine' ? report.payments.filter(payment => Number(payment.fine_amount) > 0 && report.charges.find(charge => charge.id === payment.charge_id)?.type !== 'fine') : [];
                    const transferredFines = key === 'fine' ? report.transfers.filter(transfer => Number(transfer.fine_amount) > 0 && report.charges.find(charge => charge.id === transfer.charge_id)?.type !== 'fine') : [];
                    return <div key={key} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-black text-slate-900">{conceptLabels[key]}</h2><span className="text-sm text-slate-600">{charges.length} cargos · {money(summary.concepts[key].applied)} aplicado · {money(summary.concepts[key].pending)} pendiente</span></div>{charges.length ? <div className="grid gap-3">{charges.map(chargeRow)}</div> : <p className="text-sm text-slate-500">{key === 'fine' ? 'No hay cargos de multa independientes.' : 'No hay cargos registrados.'}</p>}{(attachedFines.length > 0 || transferredFines.length > 0) && <div className="mt-4 rounded-xl border border-emerald-100 bg-white p-4"><h3 className="font-bold text-slate-800">Multas aplicadas junto a otros cargos</h3>{attachedFines.map(payment => <p key={payment.id} className="mt-2 text-sm text-slate-600">{date(payment.paid_at)} · Comprobante {money(payment.fine_amount)} · {chargeLabels[report.charges.find(charge => charge.id === payment.charge_id)?.type || ''] || 'Cargo'}{payment.transaction_id ? ` · Ref. ${payment.transaction_id}` : ''}</p>)}{transferredFines.map(transfer => <p key={transfer.id} className="mt-2 text-sm text-slate-600">{date(transfer.applied_at)} · Compensación interna {money(transfer.fine_amount)}</p>)}</div>}</div>;
                })}
            </section>
            <section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-lg font-black text-slate-900">Préstamos realizados</h2>{report.loans.length ? <div className="mt-3 grid gap-3 sm:grid-cols-2">{report.loans.map(loan => <div key={loan.id} className="rounded-xl border border-slate-200 p-4"><div className="flex justify-between gap-2"><strong className="text-slate-900">{money(loan.original_amount ?? loan.amount)}</strong><span className={['paid', 'completed'].includes(loan.effective_status) ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>{['paid', 'completed'].includes(loan.effective_status) ? 'Saldado' : ['cancelled', 'rejected'].includes(loan.effective_status) ? 'Cancelado' : 'En proceso'}</span></div><p className="mt-1 text-sm text-slate-600">Registrado: {date(loan.created_at)} · {loan.term_months} meses · {Number(loan.interest_rate)}% de interés</p>{loan.notes && <p className="mt-1 text-xs text-slate-500">{loan.notes}</p>}</div>)}</div> : <p className="mt-2 text-sm text-slate-500">No hay préstamos registrados.</p>}</section>
        </>}
    </div>;
}
