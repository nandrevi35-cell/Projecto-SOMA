"use client";

import WhatsAppMessagePreview from '@/components/ui/WhatsAppMessagePreview';
import type { Dispatch, SetStateAction } from 'react';
import { money } from './closeoutShared';
import type { CloseoutMember } from './closeoutShared';

export function DraftMessageModal({
  draftError,
  draftLoading,
  draftMember,
  draftMessage,
  setDraftMember,
}: {
  draftError: string;
  draftLoading: boolean;
  draftMember: CloseoutMember;
  draftMessage: string;
  setDraftMember: Dispatch<SetStateAction<CloseoutMember | null>>;
}) {
  return (
    <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="draft-preview-title">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-emerald-700">Vista previa · cierre anual</p>
            <h3 id="draft-preview-title" className="mt-1 text-xl font-black text-slate-950">{draftMember.fullName}</h3>
          </div>
          <button type="button" onClick={() => setDraftMember(null)} className="rounded-lg px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100">Cerrar</button>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl bg-emerald-50 p-4 text-sm sm:grid-cols-4">
          <div><p className="text-xs text-slate-600">Cuotas</p><strong>{money(draftMember.feeRefund)}</strong></div>
          <div><p className="text-xs text-slate-600">Interés</p><strong>{money(draftMember.interestRefund)}</strong></div>
          <div><p className="text-xs text-slate-600">Agasajo</p><strong>{money(draftMember.agasajoRefund)}</strong></div>
          <div><p className="text-xs text-slate-600">Total previsto</p><strong>{money(draftMember.remaining)}</strong></div>
        </div>
        {draftMember.outstandingDebt > 0.009 && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Deuda pendiente: {money(draftMember.outstandingDebt)}. Revísala antes de registrar una entrega real.</p>}
        <p className="mt-5 text-sm font-bold text-slate-900">Mensaje para el socio</p>
        {draftLoading && <p className="mt-2 text-sm text-slate-600">Preparando mensaje…</p>}
        {draftError && <p role="alert" className="mt-2 text-sm font-semibold text-rose-700">{draftError}</p>}
        {draftMessage && <WhatsAppMessagePreview message={draftMessage} className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800" />}
        <p className="mt-4 text-xs text-slate-600">Vista previa: no registra dinero ni envía mensajes.</p>
      </div>
    </div>
  );
}
