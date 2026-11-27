"use client";

import SomaSelect from '@/components/ui/SomaSelect';
import WhatsAppMessagePreview from '@/components/ui/WhatsAppMessagePreview';
import type { Dispatch, SetStateAction } from 'react';
import { money } from './closeoutShared';
import type { CloseoutMember } from './closeoutShared';

export function RecordPayoutModal({
  amount,
  debtReviewed,
  error,
  messageBreakdown,
  messagePreview,
  method,
  payoutMember,
  previewMessage,
  proofFile,
  proofPreviewUrl,
  record,
  reference,
  saving,
  setAmount,
  setDebtReviewed,
  setMethod,
  setPayoutMember,
  setProofFile,
  setProofPreviewUrl,
  setReference,
}: {
  amount: string;
  debtReviewed: boolean;
  error: string;
  messageBreakdown: { fee: number; interest: number; agasajo: number; extra?: number; reward?: number; recovery?: number; remainingAfter: number; } | null;
  messagePreview: string;
  method: "cash" | "transfer" | "other";
  payoutMember: CloseoutMember;
  previewMessage: () => Promise<void>;
  proofFile: File | null;
  proofPreviewUrl: string;
  record: () => Promise<void>;
  reference: string;
  saving: boolean;
  setAmount: Dispatch<SetStateAction<string>>;
  setDebtReviewed: Dispatch<SetStateAction<boolean>>;
  setMethod: Dispatch<SetStateAction<"cash" | "transfer" | "other">>;
  setPayoutMember: Dispatch<SetStateAction<CloseoutMember | null>>;
  setProofFile: Dispatch<SetStateAction<File | null>>;
  setProofPreviewUrl: Dispatch<SetStateAction<string>>;
  setReference: Dispatch<SetStateAction<string>>;
}) {
  return (
    <div
      className="soma-sheet fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payout-title"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void record();
        }}
        className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div>
          <h3 id="payout-title" className="text-xl font-black">
            Confirmar entrega
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            {payoutMember.fullName} · saldo {money(payoutMember.remaining)}
          </p>
        </div>
        <p className="rounded-lg bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          Al confirmar, el importe saldrá del efectivo disponible del grupo.
          No uses este registro para simular.
        </p>
        {payoutMember.status === "suspended" && payoutMember.suspensionWithheld !== undefined && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            Interés antes de suspensión: <strong>{money(payoutMember.interestBeforeSuspension || 0)}</strong> · Interés retenido: <strong>{money(payoutMember.suspensionWithheld)}</strong> · Interés a entregar: <strong>{money(payoutMember.interestRefund)}</strong>.
          </p>
        )}
        {payoutMember.outstandingDebt > 0.009 && (
          <label className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
            <input
              type="checkbox"
              required
              checked={debtReviewed}
              onChange={(event) => setDebtReviewed(event.target.checked)}
              className="mt-0.5 accent-rose-700"
            />
            <span>
              Este socio tiene {money(payoutMember.outstandingDebt)} en
              obligaciones pendientes. Revisé su situación y confirmo que
              esta entrega no las está compensando automáticamente.
            </span>
          </label>
        )}
        <label className="block text-sm font-bold">
          Importe
          <input
            required
            type="number"
            min="0.01"
            max={payoutMember.remaining}
            step="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
        </label>
        <SomaSelect
          label="Método"
          value={method}
          onChange={(value) => setMethod(value as typeof method)}
          options={[
            { value: "transfer", label: "Transferencia" },
            { value: "cash", label: "Efectivo" },
            { value: "other", label: "Otro" },
          ]}
        />
        <label className="block text-sm font-bold">
          Referencia o constancia
          <input
            required
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder="Número de transferencia o recibo"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        {method === "transfer" && (
          <label className="block rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-bold text-emerald-950">
            Comprobante de transferencia · JPG, PNG o PDF · máximo 5 MB
            <input type="file" required accept="image/jpeg,image/png,application/pdf" onChange={(event) => {
              const file = event.target.files?.[0] || null;
              setProofFile(file);
              setProofPreviewUrl(file ? URL.createObjectURL(file) : "");
            }} className="mt-2 block w-full text-xs" />
            {proofFile && <span className="mt-1 block font-normal">{proofFile.name}</span>}
            {proofPreviewUrl && proofFile && <object data={proofPreviewUrl} type={proofFile.type} aria-label="Vista previa del comprobante" className="mt-2 h-40 w-full rounded-lg border border-emerald-200 bg-white" />}
          </label>
        )}
        {method === "transfer" && (
          <p className={`rounded-lg p-3 text-xs font-semibold ${payoutMember.phone ? "bg-slate-50 text-slate-700" : "bg-rose-50 text-rose-800"}`}>
            {payoutMember.phone ? `WhatsApp del socio: ${payoutMember.phone}` : "El socio no tiene teléfono. La entrega quedará registrada, pero el aviso fallará hasta que se actualice su contacto y se reintente."}
          </p>
        )}
        {method === "transfer" && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <p className="font-bold text-slate-900">Aviso al socio</p>
            <p className="mt-1">Se adjuntará este comprobante. El historial mostrará si el aviso se envió o falló.</p>
            <button type="button" disabled={saving || !reference.trim() || !Number(amount)} onClick={() => void previewMessage()} className="mt-2 font-bold text-emerald-700 underline disabled:opacity-40">Vista previa del mensaje</button>
            {messagePreview && <WhatsAppMessagePreview message={messagePreview} className="mt-3 max-h-48 overflow-auto rounded-lg bg-white p-3 text-xs leading-relaxed text-slate-800" />}
            {messageBreakdown && <p className="mt-2 font-semibold">Esta entrega: cuotas {money(messageBreakdown.fee)} · interés {money(messageBreakdown.interest)} · agasajo {money(messageBreakdown.agasajo)}{(messageBreakdown.extra ?? 0) > 0.004 ? ` · ahorro extra ${money(messageBreakdown.extra!)}` : ''}{(messageBreakdown.reward ?? 0) > 0.004 ? ` · premio ${money(messageBreakdown.reward!)}` : ''}{(messageBreakdown.recovery ?? 0) > 0.004 ? ` · cobrado después ${money(messageBreakdown.recovery!)}` : ''}. Restará {money(messageBreakdown.remainingAfter)}.</p>}
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs font-bold text-rose-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setPayoutMember(null)}
            className="rounded-lg px-4 py-2 text-sm font-bold text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            {method === "transfer" ? "Registrar y avisar" : "Confirmar entrega"}
          </button>
        </div>
      </form>
    </div>
  );
}
