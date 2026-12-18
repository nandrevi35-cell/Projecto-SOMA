"use client";

import { History, MessageCircle, Paperclip, RotateCcw, Send } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import WhatsAppMessagePreview from '@/components/ui/WhatsAppMessagePreview';
import type { Dispatch, SetStateAction } from 'react';
import { money, methodLabel } from './closeoutShared';
import { fundChargeLabel } from '@/lib/closeoutFund';
import type { Payout, Closeout } from './closeoutShared';
import { useAdminAccess } from '@/context/AdminAccessContext';

export function CloseoutPayoutHistory({
  baseUrl,
  data,
  retryNotification,
  saving,
  setError,
  setReversalReason,
  setReversing,
}: {
  baseUrl: string;
  data: Closeout;
  retryNotification: (payout: Payout) => Promise<string | null>;
  saving: boolean;
  setError: Dispatch<SetStateAction<string>>;
  setReversalReason: Dispatch<SetStateAction<string>>;
  setReversing: Dispatch<SetStateAction<Payout | null>>;
}) {
  const { sendWhatsApp } = useAdminAccess();
  // Avisos de un descuento del fondo (docs/fondo-del-cierre.md): salen solos al descontar; este
  // botón los manda para un descuento de antes o los reintenta, sin repetir uno ya enviado.
  const [notifying, setNotifying] = useState<string | null>(null);
  const notifyFundDebit = async (payout: Payout) => {
    setNotifying(payout.id);
    try {
      const res = await fetch(`${baseUrl}/fund/debits/${encodeURIComponent(payout.id)}/notify`, { method: 'POST' });
      const body = await res.json().catch(() => null) as { queued?: number; message?: string } | null;
      if (!res.ok) throw new Error(body?.message || 'No se pudieron enviar los avisos');
      if ((body?.queued ?? 0) > 0) toast.success(body?.queued === 1 ? 'Se envió 1 aviso por WhatsApp' : `Se enviaron ${body?.queued} avisos por WhatsApp`);
      else toast.info('Los avisos de este descuento ya se habían enviado (o nadie tiene WhatsApp registrado).');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudieron enviar los avisos');
    } finally {
      setNotifying(null);
    }
  };
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <History size={17} className="text-slate-600" />
        <h3 className="font-semibold">Historial de entregas</h3>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
          {data.payouts.length}
        </span>
      </div>
      {data.payouts.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-200 p-4">
          <History
            size={22}
            aria-hidden="true"
            className="shrink-0 text-slate-300"
          />
          <div>
            <p className="text-sm font-medium text-slate-600">
              Todavía no hay entregas registradas
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Las entregas confirmadas y sus comprobantes aparecerán
              aquí.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {data.payouts.map((payout) => (
            <div
              key={payout.id}
              className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${payout.reversedAt ? "border-slate-200 bg-slate-50 opacity-70" : "border-emerald-100 bg-emerald-50/40"}`}
            >
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {payout.fullName || payout.userId} ·{" "}
                  {money(payout.amount)}
                </p>
                <p className="text-xs text-slate-600">
                  {new Date(payout.paidAt).toLocaleString("es-EC")} ·{" "}
                  {methodLabel[payout.method]}{payout.reference ? ` · ${payout.reference}` : ""}
                </p>
                {payout.method === "fund" && (
                  <p className="text-xs text-[#7A5B12]">
                    Pagó{payout.beneficiaryName && payout.beneficiaryUserId !== payout.userId ? ` valores de ${payout.beneficiaryName}` : " sus valores"}:{" "}
                    {(payout.fundItems ?? []).map((item) => `${fundChargeLabel(item.type, item.period)} ${money(item.amount)}`).join(" · ") || "comprobante revertido"}
                  </p>
                )}
                <p className="text-[11px] text-slate-500">
                  Cuotas {money(payout.feeAmount)} · Interés{" "}
                  {money(payout.interestAmount)} · Agasajo{" "}
                  {money(payout.agasajoAmount)}
                </p>
                {payout.reversedAt && (
                  <p className="mt-1 text-xs font-bold text-rose-700">
                    Revertido: {payout.reversalReason}
                  </p>
                )}
                {payout.correctionStatus && (
                  <p
                    className={`text-xs font-bold ${payout.correctionStatus === "sent" ? "text-emerald-700" : payout.correctionStatus === "failed" ? "text-rose-700" : "text-amber-700"}`}
                  >
                    Corrección al socio:{" "}
                    {payout.correctionStatus === "sent"
                      ? "enviada"
                      : payout.correctionStatus === "failed"
                        ? "fallida"
                        : "pendiente"}
                    {payout.correctionError &&
                      ` · ${payout.correctionError}`}
                  </p>
                )}
                {payout.notificationStatus && (
                  <p
                    className={`mt-1 text-xs font-bold ${payout.notificationStatus === "sent" ? "text-emerald-700" : payout.notificationStatus === "failed" ? "text-rose-700" : "text-amber-700"}`}
                  >
                    {payout.notificationStatus === "sent"
                      ? "Aviso enviado por WhatsApp"
                      : payout.notificationStatus === "failed"
                        ? `Aviso fallido${payout.notificationError ? `: ${payout.notificationError}` : ""}`
                        : "Aviso pendiente de envío"}
                    {payout.notificationSentAt &&
                      ` · ${new Date(payout.notificationSentAt).toLocaleString("es-EC")}`}
                    {payout.notificationAttempts > 0 &&
                      ` · ${payout.notificationAttempts} ${payout.notificationAttempts === 1 ? "intento" : "intentos"}`}
                  </p>
                )}
                {payout.notificationMessage && (
                  <details className="mt-1 text-xs text-slate-700">
                    <summary className="cursor-pointer font-bold text-emerald-800">
                      Ver mensaje registrado
                    </summary>
                    <WhatsAppMessagePreview message={payout.notificationMessage} className="mt-2 max-h-48 overflow-auto rounded-lg border border-slate-200 bg-white p-3 leading-relaxed" />
                  </details>
                )}
                {payout.attempts?.length > 0 && (
                  <details className="mt-1 text-xs text-slate-700">
                    <summary className="cursor-pointer font-bold text-slate-700">
                      Historial de envíos
                    </summary>
                    <ol className="mt-2 space-y-1 border-l-2 border-slate-200 pl-3">
                      {payout.attempts.map((attempt) => (
                        <li key={attempt.id}>
                          {new Date(attempt.createdAt).toLocaleString(
                            "es-EC",
                          )}{" "}
                          · {attempt.phone} ·{" "}
                          {attempt.status === "sent"
                            ? "Enviado"
                            : attempt.status === "queued"
                              ? "En cola"
                              : "Fallido"}
                          {attempt.error && ` · ${attempt.error}`}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {payout.proofId && (
                  <a
                    href={`${baseUrl}/payouts/${payout.id}/proof`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-xs font-bold text-sky-700 hover:underline"
                  >
                    <Paperclip size={13} /> Ver comprobante
                  </a>
                )}
                {sendWhatsApp && !payout.reversedAt &&
                  payout.notificationStatus === "failed" && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void retryNotification(payout)}
                      className="flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline disabled:opacity-50"
                    >
                      <Send size={13} /> Reintentar aviso
                    </button>
                  )}
                {sendWhatsApp && !payout.reversedAt && payout.method === "fund" && (
                  <button
                    type="button"
                    disabled={notifying !== null}
                    onClick={() => void notifyFundDebit(payout)}
                    className="flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline disabled:opacity-50"
                  >
                    <MessageCircle size={13} /> {notifying === payout.id ? "Enviando…" : "Enviar avisos"}
                  </button>
                )}
                {!payout.reversedAt && (
                  <button
                    type="button"
                    onClick={() => {
                      setReversing(payout);
                      setReversalReason("");
                      setError("");
                    }}
                    className="flex items-center gap-1 self-start text-xs font-bold text-rose-700 hover:underline"
                  >
                    <RotateCcw size={13} />
                    Revertir con motivo
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
