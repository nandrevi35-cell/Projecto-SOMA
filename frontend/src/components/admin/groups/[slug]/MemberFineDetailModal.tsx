'use client';
/* eslint-disable @next/next/no-img-element -- Las imágenes de comprobantes pueden ser URLs o datos externos no configurados para next/image. */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CreditCard, FileText, Scale, X, ZoomIn } from 'lucide-react';
import { ReportCharge, ReportPayment, ReportTransfer } from '@/lib/memberReport';

export type FineSelection =
  | { kind: 'charge'; charge: ReportCharge; payments: ReportPayment[]; transfers: ReportTransfer[] }
  | { kind: 'payment'; charge: ReportCharge | undefined; payment: ReportPayment }
  | { kind: 'transfer'; charge: ReportCharge | undefined; transfer: ReportTransfer };

const money = (value: number | string | null | undefined) => new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(Number(value) || 0);
const date = (value: string | null | undefined) => value ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : 'Sin fecha registrada';
const chargeLabels: Record<string, string> = {
  fee: 'Cuota de ahorro', agasajo: 'Agasajo', adminFee: 'Administración', admin_fee: 'Administración',
  loan_capital: 'Capital de préstamo', loan_interest: 'Interés de préstamo', loan_payment: 'Cuota de préstamo',
  fine: 'Multa', extra_activity: 'Actividad adicional',
};

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-slate-100 py-2.5 text-sm last:border-0">
    <dt className="font-semibold text-slate-500">{label}</dt><dd className="break-all font-bold text-slate-800">{value}</dd>
  </div>;
}

export default function MemberFineDetailModal({ selection, memberName, onClose }: { selection: FineSelection | null; memberName: string; onClose: () => void }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!selection) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { if (previewUrl) setPreviewUrl(null); else onClose(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selection, previewUrl, onClose]);
  if (!selection || typeof document === 'undefined') return null;

  const charge = selection.charge;
  const payment = selection.kind === 'payment' ? selection.payment : null;
  const transfer = selection.kind === 'transfer' ? selection.transfer : null;
  const amount = selection.kind === 'charge' ? Number(selection.charge.amount) : Number(payment?.fine_amount ?? transfer?.fine_amount);
  const applied = selection.kind === 'charge' ? Math.min(amount, Math.max(0, Number(selection.charge.paid_amount) || 0)) : amount;
  const pending = Math.max(0, amount - applied);
  const url = payment?.voucher_url || null;

  return createPortal(<>
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="member-fine-detail-title" className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50 p-5 sm:p-6">
          <div className="flex items-start gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700"><Scale className="h-5 w-5" aria-hidden="true" /></span><div><p className="text-xs font-black uppercase tracking-wider text-rose-700">Historial de multas</p><h2 id="member-fine-detail-title" className="text-xl font-black text-slate-900">Detalle de multa</h2><p className="mt-0.5 text-sm text-slate-500">{memberName}</p></div></div>
          <button type="button" onClick={onClose} aria-label="Cerrar detalle de multa" className="rounded-xl p-2 text-slate-500 hover:bg-slate-200"><X className="h-5 w-5" /></button>
        </header>
        <div className="space-y-5 overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-3 gap-2 rounded-2xl border border-rose-100 bg-rose-50 p-3 text-center sm:gap-3">
            <div><p className="text-[10px] font-black uppercase tracking-wider text-rose-700">Multa</p><p className="mt-1 text-lg font-black text-slate-900">{money(amount)}</p></div>
            <div><p className="text-[10px] font-black uppercase tracking-wider text-emerald-700">Aplicado</p><p className="mt-1 text-lg font-black text-emerald-700">{money(applied)}</p></div>
            <div><p className="text-[10px] font-black uppercase tracking-wider text-amber-700">Pendiente</p><p className="mt-1 text-lg font-black text-amber-700">{money(pending)}</p></div>
          </div>
          <div><h3 className="mb-1 text-xs font-black uppercase tracking-wider text-slate-500">Origen de la multa</h3><dl>
            <Detail label="Registro" value={selection.kind === 'charge' ? 'Cargo de multa independiente' : 'Multa incluida en otro cargo'} />
            {charge && <><Detail label="Cargo asociado" value={chargeLabels[charge.type] || charge.type} />{charge.period && <Detail label="Período" value={charge.period} />}<Detail label="Vencimiento" value={date(charge.due_date)} />{selection.kind !== 'charge' && <Detail label="Valor del cargo asociado" value={money(charge.amount)} />}{charge.notes && <Detail label="Nota del cargo" value={charge.notes} />}</>}
            {selection.kind === 'charge' && <><Detail label="Cargo registrado" value={date(selection.charge.created_at)} />{selection.charge.paid_at && <Detail label="Cargo saldado" value={date(selection.charge.paid_at)} />}</>}
            {payment && <><Detail label="Fecha del comprobante" value={date(payment.paid_at)} /><Detail label="Asignado a este cargo" value={money(payment.amount)} />{payment.voucher_amount != null && <Detail label="Total del comprobante" value={money(payment.voucher_amount)} />}{payment.transaction_id && <Detail label="Referencia" value={payment.transaction_id} />}{payment.bank_name && <Detail label="Banco" value={payment.bank_name} />}{(payment.origin_name || payment.destination_name) && <Detail label="Origen → destino" value={`${payment.origin_name || '—'} → ${payment.destination_name || '—'}`} />}</>}
            {transfer && <><Detail label="Fecha de compensación" value={date(transfer.applied_at)} /><Detail label="Compensación aplicada al cargo" value={money(transfer.amount)} /></>}
          </dl></div>
          {selection.kind === 'charge' && (selection.payments.length > 0 || selection.transfers.length > 0) && <div><h3 className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500">Cómo se saldó</h3><div className="space-y-2">
            {selection.payments.map(item => <div key={item.id} className="flex gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-3 text-sm"><CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" /><div><p className="font-bold text-slate-800">Comprobante · {money(item.amount)}</p><p className="text-slate-600">{date(item.paid_at)}{item.transaction_id ? ` · Ref. ${item.transaction_id}` : ''}{item.bank_name ? ` · ${item.bank_name}` : ''}</p>{item.voucher_url && <button type="button" onClick={() => setPreviewUrl(item.voucher_url || null)} className="mt-1 font-bold text-emerald-700 underline hover:text-emerald-900">Ver comprobante</button>}</div></div>)}
            {selection.transfers.map(item => <div key={item.id} className="flex gap-3 rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm"><ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" /><div><p className="font-bold text-slate-800">Compensación interna · {money(item.amount)}</p><p className="text-slate-600">{date(item.applied_at)}</p></div></div>)}
          </div></div>}
          {url && <div><h3 className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500"><FileText className="h-4 w-4" aria-hidden="true" /> Comprobante</h3><button type="button" onClick={() => setPreviewUrl(url)} className="group flex items-center gap-3 rounded-xl border border-slate-200 p-2 text-left hover:border-emerald-400"><img src={url} alt="Vista previa del comprobante" className="h-16 w-16 rounded-lg object-cover" /><span className="flex items-center gap-1 text-sm font-bold text-emerald-700"><ZoomIn className="h-4 w-4" /> Ver comprobante completo</span></button></div>}
          {transfer && <p className="rounded-xl bg-sky-50 p-3 text-xs text-sky-800">Esta compensación mueve un saldo existente; no representa dinero nuevo recibido.</p>}
        </div>
        <footer className="border-t border-slate-100 p-4"><button type="button" onClick={onClose} className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800">Cerrar</button></footer>
      </section>
    </div>
    {previewUrl && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-5" onClick={() => setPreviewUrl(null)}><button type="button" aria-label="Cerrar comprobante" onClick={() => setPreviewUrl(null)} className="absolute right-5 top-5 rounded-full bg-white/15 p-2 text-white"><X className="h-6 w-6" /></button><img src={previewUrl} alt="Comprobante completo" className="max-h-full max-w-full object-contain" onClick={event => event.stopPropagation()} /></div>}
  </>, document.body);
}
