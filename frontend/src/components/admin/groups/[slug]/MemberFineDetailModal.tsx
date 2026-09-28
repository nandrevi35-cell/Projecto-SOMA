'use client';
/* eslint-disable @next/next/no-img-element -- Las imágenes de recibos tienen origen dinámico y no están optimizadas por Next. */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, CreditCard, Scale, X, ZoomIn } from 'lucide-react';
import type { ReportCharge, ReportLoan, ReportPayment, ReportTransfer } from '@/lib/memberReport';
import { calendarDaysLate, chargeName, currentFineReconstruction, legacyFineOrigin, periodName, readableChargeNote, storedFineAssessment, storedFineRule } from '@/lib/fineHistory';

export type FineSelection =
  | { kind: 'charge'; charge: ReportCharge; payments: ReportPayment[]; transfers: ReportTransfer[] }
  | { kind: 'payment'; charge: ReportCharge | undefined; payment: ReportPayment }
  | { kind: 'transfer'; charge: ReportCharge | undefined; transfer: ReportTransfer };

const money = (value: number | string | null | undefined) => new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(Number(value) || 0);
const date = (value: string | null | undefined) => value ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : 'Sin fecha registrada';
const imageFor = (payment: ReportPayment) => payment.intake_id
  ? `/api/admin/receipt-review/${encodeURIComponent(payment.intake_id)}/image`
  : payment.voucher_url && /^(https?:\/\/|data:image\/|\/api\/)/.test(payment.voucher_url) ? payment.voucher_url : null;

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-slate-100 py-2.5 text-sm last:border-0"><dt className="font-semibold text-slate-500">{label}</dt><dd className="font-bold text-slate-900">{value}</dd></div>;
}

export default function MemberFineDetailModal({ selection, memberName, loans, allPayments, groupConfig, onClose }: {
  selection: FineSelection | null; memberName: string; loans: ReportLoan[]; allPayments: ReportPayment[]; groupConfig?: Record<string, unknown> | null; onClose: () => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!selection) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { if (previewUrl) setPreviewUrl(null); else onClose(); }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [selection, previewUrl, onClose]);
  if (!selection || typeof document === 'undefined') return null;

  const fineCharge = selection.kind === 'charge' ? selection.charge : null;
  const legacyOrigin = legacyFineOrigin(fineCharge?.notes);
  const payment = selection.kind === 'payment' ? selection.payment : null;
  const transfer = selection.kind === 'transfer' ? selection.transfer : null;
  const related = selection.kind === 'charge' ? null : selection.charge;
  const frozenAudits = fineCharge ? allPayments.flatMap(item => {
    const audit = storedFineAssessment(item);
    return audit && audit.frozenNow > 0 && audit.frozenPeriod === fineCharge.period ? [audit] : [];
  }) : [];
  const frozenAuditsComplete = fineCharge && Math.abs(frozenAudits.reduce((sum, item) => sum + item.frozenNow, 0) - Number(fineCharge.amount)) < 0.009;
  const stored = payment ? storedFineAssessment(payment) : frozenAuditsComplete && frozenAudits.length === 1 ? frozenAudits[0] : null;
  const multipleOrigins = !!(frozenAuditsComplete && frozenAudits.length > 1);
  const sourceType = multipleOrigins ? null : stored?.sourceType || fineCharge?.source_type || legacyOrigin?.type || related?.type || null;
  const sourcePeriod = multipleOrigins ? null : stored?.sourcePeriod || fineCharge?.source_period || legacyOrigin?.period || related?.period || null;
  const sourceDue = multipleOrigins ? null : stored?.sourceDueDate || fineCharge?.source_due_date || related?.due_date || null;
  const sourceAmount = multipleOrigins ? null : stored?.sourceAmount ?? fineCharge?.source_amount ?? related?.amount ?? null;
  const sourceLoanId = fineCharge?.source_loan_id || related?.loan_id || null;
  const assessedAt = fineCharge?.due_date || payment?.paid_at || transfer?.applied_at || null;
  const days = stored?.days ?? calendarDaysLate(sourceDue, assessedAt);
  const amount = Number(fineCharge?.amount ?? payment?.fine_amount ?? transfer?.fine_amount ?? 0);
  const applied = fineCharge ? Math.min(amount, Math.max(0, Number(fineCharge.paid_amount || 0))) : amount;
  const pending = Math.max(0, amount - applied);
  const reconstruction = !stored && !multipleOrigins && sourceType && sourceAmount != null && sourceDue
    ? currentFineReconstruction({ charge: { type: sourceType, amount: sourceAmount, loan_id: sourceLoanId, due_date: sourceDue }, loans, groupConfig, asOf: assessedAt, recorded: amount })
    : null;
  const sourceNote = multipleOrigins ? null : readableChargeNote(fineCharge?.source_notes || related?.notes);
  const voucherImage = payment ? imageFor(payment) : null;

  return createPortal(<>
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="member-fine-detail-title" className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50 p-5 sm:p-6">
          <div className="flex items-start gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700"><Scale className="h-5 w-5" aria-hidden="true" /></span><div><p className="text-xs font-black uppercase tracking-wider text-rose-700">Multa por atraso</p><h2 id="member-fine-detail-title" className="text-xl font-black text-slate-900">{multipleOrigins ? 'Varias obligaciones' : sourceType ? chargeName(sourceType) : 'Detalle de multa'}</h2><p className="mt-0.5 text-sm text-slate-500">{memberName}{sourcePeriod ? ` · ${periodName(sourcePeriod) || sourcePeriod}` : ''}</p></div></div>
          <button type="button" onClick={onClose} aria-label="Cerrar detalle de multa" className="rounded-xl p-2 text-slate-500 hover:bg-slate-200"><X className="h-5 w-5" /></button>
        </header>
        <div className="space-y-5 overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-3 gap-2 rounded-2xl border border-rose-100 bg-rose-50 p-3 text-center sm:gap-3">
            <div><p className="text-[10px] font-black uppercase tracking-wider text-rose-700">Multa registrada</p><p className="mt-1 text-lg font-black text-slate-900">{money(amount)}</p></div>
            <div><p className="text-[10px] font-black uppercase tracking-wider text-emerald-700">Pagado</p><p className="mt-1 text-lg font-black text-emerald-700">{money(applied)}</p></div>
            <div><p className="text-[10px] font-black uppercase tracking-wider text-amber-700">Por pagar</p><p className="mt-1 text-lg font-black text-amber-700">{money(pending)}</p></div>
          </div>

          <section aria-label="Origen y días de atraso">
            <h3 className="mb-1 flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500"><CalendarDays className="h-4 w-4" aria-hidden="true" /> Obligación que generó la multa</h3>
            <dl>
              <Fact label="Concepto" value={multipleOrigins ? `${frozenAudits.length} obligaciones con atraso` : sourceType ? chargeName(sourceType) : 'Origen no conservado en el registro'} />
              {sourceNote && <Fact label="Cuota" value={sourceNote} />}
              {sourcePeriod && <Fact label="Mes de la obligación" value={periodName(sourcePeriod) || sourcePeriod} />}
              {sourceAmount != null && <Fact label="Valor original de la obligación" value={money(sourceAmount)} />}
              {sourceDue && <Fact label="Venció el" value={date(sourceDue)} />}
              {assessedAt && <Fact label="Multa determinada el" value={date(assessedAt)} />}
              {days !== null && <Fact label="Días de atraso" value={`${days} ${days === 1 ? 'día' : 'días'}`} />}
            </dl>
            {fineCharge && !frozenAuditsComplete && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">Al pagar la obligación principal quedó una multa por cobrar. Un cargo de multa puede reunir varias penalizaciones del mismo mes; en registros antiguos el vínculo conservado puede señalar solo el último cargo relacionado.</p>}
          </section>

          <section aria-label="Cálculo de la multa" className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="text-sm font-black text-slate-900">¿Cómo se obtuvo el importe?</h3>
            {multipleOrigins ? <div className="mt-3 space-y-3">{frozenAudits.map((audit, index) => <div key={index} className="rounded-xl border border-rose-100 bg-white p-3 text-sm"><p className="font-bold text-slate-900">{chargeName(audit.sourceType)} · {periodName(audit.sourcePeriod) || audit.sourcePeriod} · {money(audit.frozenNow)}</p><p className="mt-1 text-slate-600">Base {money(audit.base)} · {audit.days} días de atraso</p><p className="mt-1 font-semibold text-slate-800">{storedFineRule(audit)} = {money(audit.calculatedTotal)}</p>{audit.alreadyPaid > 0 && <p className="text-slate-600">Multa pagada previamente: {money(audit.alreadyPaid)}</p>}{audit.paidNow > 0 && <p className="text-slate-600">Pagado con la cuota: {money(audit.paidNow)}</p>}<p className="font-bold text-rose-700">Quedó por cobrar: {money(audit.frozenNow)}</p></div>)}</div>
              : stored ? <><p className="mt-2 text-sm font-semibold text-slate-800">Base usada: {money(stored.base)} · {stored.days} días de atraso</p><p className="mt-1 text-sm font-semibold text-slate-900">{storedFineRule(stored)} = {money(stored.calculatedTotal)}</p>{stored.alreadyPaid > 0 && <p className="mt-1 text-sm text-slate-600">Multa pagada antes: {money(stored.alreadyPaid)}</p>}{stored.paidNow > 0 && <p className="mt-1 text-sm text-slate-600">Pagado con la obligación: {money(stored.paidNow)}</p>}{stored.frozenNow > 0 && <p className="mt-1 text-sm font-bold text-rose-700">Quedó por cobrar: {money(stored.frozenNow)}</p>}<p className="mt-2 text-xs text-emerald-700">Cálculo conservado al registrar el pago.</p></>
              : reconstruction ? <><p className="mt-2 text-sm font-semibold text-slate-800">{reconstruction.rule} = {money(reconstruction.expected)}</p><p className="mt-2 text-xs leading-relaxed text-slate-600">La regla configurada hoy reproduce el importe registrado. El sistema anterior no guardó la tasa ni la base exactas utilizadas el día del cobro; por eso esta es una reconstrucción, no una constancia histórica del cálculo.</p></> : <p className="mt-2 text-sm leading-relaxed text-slate-600">El importe registrado es {money(amount)}. No se guardó el desglose original de la tasa y la base, o la regla actual no reproduce ese importe. No podemos afirmar una fórmula histórica sin esos datos.</p>}
          </section>

          {(payment || (selection.kind === 'charge' && (selection.payments.length > 0 || selection.transfers.length > 0)) || transfer) && <section aria-label="Pago de la multa"><h3 className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500"><CreditCard className="h-4 w-4" aria-hidden="true" /> Cómo se pagó</h3>
            {payment && <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 text-sm"><p className="font-bold text-slate-900">Comprobante del {date(payment.paid_at)}</p><p className="mt-1 text-slate-600">{money(payment.fine_amount)} de multa dentro de {money(payment.amount)} asignados a esta obligación.</p>{payment.transaction_id && <p className="mt-1 text-slate-600">Referencia {payment.transaction_id}</p>}{payment.bank_name && <p className="text-slate-600">{payment.bank_name}</p>}{voucherImage && <button type="button" onClick={() => setPreviewUrl(voucherImage)} className="mt-2 inline-flex items-center gap-1 font-bold text-emerald-700 underline"><ZoomIn className="h-4 w-4" /> Ver comprobante</button>}</div>}
            {selection.kind === 'charge' && <div className="space-y-2">{selection.payments.map(item => <div key={item.id} className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 text-sm"><p className="font-bold text-slate-900">{money(item.amount)} pagados el {date(item.paid_at)}</p><p className="text-slate-600">{item.transaction_id ? `Referencia ${item.transaction_id}` : 'Comprobante sin referencia'}{item.bank_name ? ` · ${item.bank_name}` : ''}</p>{imageFor(item) && <button type="button" onClick={() => setPreviewUrl(imageFor(item))} className="mt-1 font-bold text-emerald-700 underline">Ver comprobante</button>}</div>)}{selection.transfers.map(item => <div key={item.id} className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm"><p className="font-bold text-slate-900">{money(item.amount)} compensados el {date(item.applied_at)}</p><p className="text-slate-600">Movimiento de saldo existente, sin ingreso de dinero nuevo.</p></div>)}</div>}
            {transfer && <div className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm"><p className="font-bold text-slate-900">{money(transfer.fine_amount)} compensados el {date(transfer.applied_at)}</p><p className="text-slate-600">Se utilizó un saldo existente, sin ingreso de dinero nuevo.</p></div>}
          </section>}
        </div>
        <footer className="border-t border-slate-100 p-4"><button type="button" onClick={onClose} className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800">Cerrar</button></footer>
      </section>
    </div>
    {previewUrl && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-5" onClick={() => setPreviewUrl(null)}><button type="button" aria-label="Cerrar comprobante" onClick={() => setPreviewUrl(null)} className="absolute right-5 top-5 rounded-full bg-white/15 p-2 text-white"><X className="h-6 w-6" /></button><img src={previewUrl} alt="Comprobante completo" className="max-h-full max-w-full object-contain" onClick={event => event.stopPropagation()} /></div>}
  </>, document.body);
}
