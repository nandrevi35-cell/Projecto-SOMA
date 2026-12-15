"use client";

import { useState } from 'react';
import { Paperclip } from 'lucide-react';
import WhatsAppMessagePreview from '@/components/ui/WhatsAppMessagePreview';
import { fileBase64, money, responseOrError } from './closeoutShared';
import type { CloseoutMember } from './closeoutShared';

/**
 * «Ya le transferí» (docs/fondo-del-cierre.md): registra la transferencia de todo lo que sigue en
 * el fondo del socio y recién ahí le manda el mensaje del cierre, que cuenta lo descontado. El
 * comprobante y la referencia son opcionales: si adjuntas el comprobante, va con el mensaje.
 */
export function TransferDoneModal({ baseUrl, member, onClose, onDone }: {
  baseUrl: string;
  member: CloseoutMember;
  onClose: () => void;
  onDone: () => Promise<void> | void;
}) {
  const [reference, setReference] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [debtReviewed, setDebtReviewed] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => crypto.randomUUID());
  const owes = member.outstandingDebt > 0.009;
  const amount = member.remaining;

  const body = (extra: Record<string, unknown> = {}) => JSON.stringify({
    userId: member.userId, amount, paidAt: new Date().toISOString(), method: 'transfer', reference: reference.trim(),
    idempotencyKey: key, debtReviewed, ...extra,
  });

  const preview = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await responseOrError(fetch(`${baseUrl}/payouts/preview`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body({ hasProof: !!proof }),
      }));
      setMessage(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo preparar el mensaje');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (owes && !debtReviewed) {
      setError('Todavía debe valores: descuéntalos de su fondo o confirma que le entregas igual.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let proofId: string | undefined;
      if (proof) {
        if (proof.size === 0 || proof.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'application/pdf'].includes(proof.type)) {
          throw new Error('El comprobante tiene que ser JPG, PNG o PDF de hasta 5 MB.');
        }
        const uploaded = await responseOrError(fetch(`${baseUrl}/proofs`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: member.userId, fileName: proof.name, mimeType: proof.type, contentBase64: await fileBase64(proof) }),
        }));
        proofId = uploaded.id;
      }
      await responseOrError(fetch(`${baseUrl}/payouts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(proofId ? { proofId } : {}),
      }));
      await onDone();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo registrar la transferencia');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="transfer-done-title">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div>
          <h3 id="transfer-done-title" className="font-display text-xl font-extrabold text-slate-950">Ya le transferí</h3>
          <p className="mt-1 text-sm text-slate-600">{member.fullName}</p>
        </div>
        <div className="rounded-2xl bg-[#1E4D2B] p-4 text-[#F6F5F0]">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#C9A24A]">Transferiste</p>
          <p className="font-display text-3xl font-extrabold tabular-nums">{money(amount)}</p>
          <p className="text-sm text-[#DCE6DE]">Todo lo que sigue en su fondo{(member.fundDebited ?? 0) > 0 ? ` (ya se descontaron ${money(member.fundDebited!)})` : ''}.</p>
        </div>
        <p className="text-sm text-slate-600">Al confirmar, sale de la caja y le llega por WhatsApp el mensaje del cierre{member.phone ? '' : ' (no tiene teléfono: el aviso quedará como no enviado)'}.</p>

        {owes && (
          <label className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
            <input type="checkbox" checked={debtReviewed} onChange={(event) => setDebtReviewed(event.target.checked)} className="mt-0.5 h-5 w-5 accent-rose-700" />
            <span>Todavía debe <b>{money(member.outstandingDebt)}</b>. Lo normal es descontarlo antes de su fondo; marca aquí si igual le entregas todo.</span>
          </label>
        )}

        <label className="block text-sm font-semibold text-slate-700">
          Referencia (opcional)
          <input value={reference} onChange={(event) => { setReference(event.target.value); setMessage(''); }} placeholder="N.º de la transferencia" className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-base sm:text-sm" />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 text-sm text-slate-600">
          <Paperclip className="h-4 w-4" aria-hidden="true" />
          <span className="flex-1 truncate">{proof ? proof.name : 'Adjuntar comprobante (opcional): va con el mensaje'}</span>
          <input type="file" accept="image/jpeg,image/png,application/pdf" className="sr-only" onChange={(event) => { setProof(event.target.files?.[0] ?? null); setMessage(''); }} />
        </label>

        {message ? (
          <WhatsAppMessagePreview message={message} className="max-h-72 overflow-auto rounded-xl border border-slate-200 bg-[#F6F5F0] p-3 text-sm leading-relaxed" />
        ) : (
          <button type="button" disabled={busy} onClick={() => void preview()} className="min-h-11 w-full rounded-xl text-sm font-bold text-[#1E4D2B] ring-1 ring-[#1E4D2B]/30 disabled:opacity-50">Ver el mensaje que le llegará</button>
        )}
        {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{error}</p>}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-600 ring-1 ring-slate-200">Cancelar</button>
          <button type="button" disabled={busy || amount <= 0} onClick={() => void confirm()} className="press min-h-11 rounded-xl bg-[#1E4D2B] px-4 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Registrando…' : 'Confirmar y enviar mensaje'}</button>
        </div>
      </div>
    </div>
  );
}
