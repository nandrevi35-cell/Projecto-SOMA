"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { responseOrError, fileBase64 } from './annual-closeout/closeoutShared';
import type { AgasajoMode, CloseoutMember, Payout, Closeout } from './annual-closeout/closeoutShared';
import { ReversePayoutModal } from './annual-closeout/ReversePayoutModal';
import { RecordPayoutModal } from './annual-closeout/RecordPayoutModal';
import { DraftMessageModal } from './annual-closeout/DraftMessageModal';
import { ConfirmFreezeModal } from './annual-closeout/ConfirmFreezeModal';
import { CloseoutPayoutHistory } from './annual-closeout/CloseoutPayoutHistory';
import { CloseoutMembersTable } from './annual-closeout/CloseoutMembersTable';
import { CloseoutOverviewGrid } from './annual-closeout/CloseoutOverviewGrid';
import { CloseoutSummaryPanel } from './annual-closeout/CloseoutSummaryPanel';

export default function AnnualCloseoutTab({ groupId, cycleYear, onOpenSuspensionDetails }: { groupId: string; cycleYear?: number; onOpenSuspensionDetails?: (memberId: string) => void }) {
  const year = cycleYear ?? new Date().getFullYear();
  const [data, setData] = useState<Closeout | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<AgasajoMode>("none");
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [payoutMember, setPayoutMember] = useState<CloseoutMember | null>(null);
  const [payoutKey, setPayoutKey] = useState("");
  const [debtReviewed, setDebtReviewed] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "transfer" | "other">(
    "transfer",
  );
  const [reference, setReference] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState("");
  const [messagePreview, setMessagePreview] = useState("");
  const [messageBreakdown, setMessageBreakdown] = useState<{ fee: number; interest: number; agasajo: number; remainingAfter: number } | null>(null);
  const [draftMember, setDraftMember] = useState<CloseoutMember | null>(null);
  const [draftMessage, setDraftMessage] = useState("");
  const [draftError, setDraftError] = useState("");
  const [draftLoading, setDraftLoading] = useState(false);
  const [reversing, setReversing] = useState<Payout | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const [cashRestored, setCashRestored] = useState(false);
  const [confirmFreeze, setConfirmFreeze] = useState(false);

  const baseUrl = `/api/admin/charges/group/${groupId}/closeout/${year}`;
  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const next: Closeout = await responseOrError(
        await fetch(baseUrl, { cache: "no-store" }),
      );
      setData(next);
      setMode(next.mode);
      setSelected(next.selectedUserIds);
    } catch (cause) {
      if (!silent) {
        setData(null);
        setError(cause instanceof Error ? cause.message : "No se pudo cargar el cierre");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [baseUrl]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!data?.payouts.some((payout) => payout.notificationStatus === "queued" || payout.correctionStatus === "queued")) return;
    const timer = window.setInterval(() => void load(true), 15000);
    return () => window.clearInterval(timer);
  }, [data?.payouts, load]);
  useEffect(() => {
    setCashRestored(false);
  }, [reversing?.id]);
  useEffect(() => {
    setDebtReviewed(false);
  }, [payoutMember?.userId]);
  useEffect(() => {
    setMessagePreview("");
    setMessageBreakdown(null);
  }, [payoutMember?.userId, amount, reference, method]);
  useEffect(() => () => {
    if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
  }, [proofPreviewUrl]);
  useEffect(() => {
    const refresh = () => {
      void load();
    };
    window.addEventListener("interest-simulation-adjustments-changed", refresh);
    return () =>
      window.removeEventListener(
        "interest-simulation-adjustments-changed",
        refresh,
      );
  }, [load]);

  const filtered = useMemo(
    () =>
      (data?.members || []).filter((member) =>
        member.fullName
          .toLocaleLowerCase("es")
          .includes(search.toLocaleLowerCase("es")),
      ),
    [data?.members, search],
  );
  const configChanged =
    data &&
    (mode !== data.mode ||
      [...selected].sort().join("|") !==
        [...data.selectedUserIds].sort().join("|"));
  const freezeAllowed = new Date() >= new Date(year, 11, 1);
  const cashShortfall = data ? Math.max(0, data.totals.remaining - data.cashAvailable) : 0;
  const cashCoverage = data && data.totals.remaining > 0.009
    ? Math.min(100, Math.max(0, data.cashAvailable / data.totals.remaining * 100))
    : 100;
  const paidProgress = data && data.totals.entitlement > 0
    ? Math.min(100, Math.max(0, data.totals.paid / data.totals.entitlement * 100))
    : 0;

  const run = async (action: () => Promise<unknown>, success: string) => {
    setSaving(true);
    setError("");
    try {
      await action();
      await load();
      window.dispatchEvent(
        new CustomEvent("annual-closeout-payouts-changed", {
          detail: { groupId },
        }),
      );
      return success;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No se pudo completar la operación",
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const saveAgasajo = () =>
    run(
      () =>
        responseOrError(
          fetch(`${baseUrl}/agasajo`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode,
              userIds: mode === "selected" ? selected : [],
            }),
          }),
        ),
      "Configuración guardada",
    );

  const freeze = () =>
    run(
      () => responseOrError(fetch(`${baseUrl}/freeze`, { method: "POST" })),
      "Cierre aprobado",
    );

  const record = async () => {
    if (!payoutMember) return;
    const parsed = Number(amount.replace(",", "."));
    if (
      !Number.isFinite(parsed) ||
      parsed <= 0 ||
      parsed > payoutMember.remaining ||
      !reference.trim() ||
      (method === "transfer" && !proofFile) ||
      (payoutMember.outstandingDebt > 0.009 && !debtReviewed)
    ) {
      setError(
        "Revisa el importe, la referencia y el comprobante de transferencia.",
      );
      return;
    }
    const result = await run(
      async () => {
        let proofId: string | undefined;
        if (method === "transfer" && proofFile) {
          if (proofFile.size > 5 * 1024 * 1024 || proofFile.size === 0 ||
              !["image/jpeg", "image/png", "application/pdf"].includes(proofFile.type)) {
            throw new Error("Adjunta un JPG, PNG o PDF de hasta 5 MB.");
          }
          const uploaded = await responseOrError(fetch(`${baseUrl}/proofs`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: payoutMember.userId,
              fileName: proofFile.name,
              mimeType: proofFile.type,
              contentBase64: await fileBase64(proofFile),
            }),
          }));
          proofId = uploaded.id;
        }
        return responseOrError(fetch(`${baseUrl}/payouts`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: payoutMember.userId,
              amount: parsed,
              method,
              reference: reference.trim(),
              paidAt: new Date().toISOString(),
              idempotencyKey: payoutKey,
              debtReviewed,
              proofId,
            }),
          }));
      },
      "Entrega registrada",
    );
    if (result) {
      setPayoutMember(null);
      setPayoutKey("");
      setAmount("");
      setReference("");
      setProofFile(null);
      setProofPreviewUrl("");
      setDebtReviewed(false);
    }
  };

  const retryNotification = (payout: Payout) =>
    run(
      () => responseOrError(fetch(`${baseUrl}/payouts/${payout.id}/retry-notification`, { method: "POST" })),
      "Aviso en cola",
    );

  const previewMessage = async () => {
    if (!payoutMember) return;
    setSaving(true);
    setError("");
    try {
      const result = await responseOrError(fetch(`${baseUrl}/payouts/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: payoutMember.userId,
          amount: Number(amount.replace(",", ".")),
          paidAt: new Date().toISOString(), method, reference,
          idempotencyKey: payoutKey, debtReviewed,
        }),
      }));
      setMessagePreview(result.message);
      setMessageBreakdown({ ...result.breakdown, remainingAfter: result.remainingAfter });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo preparar el mensaje");
    } finally {
      setSaving(false);
    }
  };

  const previewDraft = async (member: CloseoutMember) => {
    setDraftMember(member);
    setDraftMessage("");
    setDraftError("");
    setDraftLoading(true);
    try {
      const result = await responseOrError(fetch(`${baseUrl}/payouts/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: member.userId,
          amount: member.remaining,
          paidAt: new Date().toISOString(),
          method: "transfer",
          reference: "EJEMPLO",
          idempotencyKey: crypto.randomUUID(),
          debtReviewed: false,
        }),
      }));
      setDraftMessage(result.message);
    } catch (cause) {
      setDraftError(cause instanceof Error ? cause.message : "No se pudo cargar la simulación");
    } finally {
      setDraftLoading(false);
    }
  };

  const reverse = async () => {
    if (!reversing || !reversalReason.trim() || !cashRestored) {
      setError(
        "Indica el motivo y confirma que el dinero no salió o ya regresó.",
      );
      return;
    }
    const result = await run(
      () =>
        responseOrError(
          fetch(`${baseUrl}/payouts/${reversing.id}/reverse`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              reason: reversalReason.trim(),
              cashRestored,
            }),
          }),
        ),
      "Entrega revertida",
    );
    if (result) {
      setReversing(null);
      setReversalReason("");
      setCashRestored(false);
    }
  };

  return (
    <section
      className="mx-auto max-w-7xl space-y-6 pb-10 text-slate-800"
      aria-labelledby="closeout-title"
    >
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-700">
            Devoluciones a socios
          </p>
          <h2
            id="closeout-title"
            className="mt-2 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl"
          >
            Cierre anual
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-500">
            Revisa el reparto de cada socio, aprueba los saldos y registra las
            entregas.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pt-2">
          {data && (
            <span
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${data.status === "draft" ? "bg-slate-200/70 text-slate-600" : "bg-emerald-100 text-emerald-800"}`}
            >
              <span
                className={`size-1.5 rounded-full ${data.status === "draft" ? "bg-slate-400" : "bg-emerald-600"}`}
              />
              {data.status === "draft" ? "Borrador" : "Aprobado"}
            </span>
          )}
          <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600">
            <CalendarDays size={14} aria-hidden="true" /> Ene–Dic {year}
          </span>
        </div>
      </header>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800"
        >
          {error}
        </p>
      )}
      {loading ? (
        <div
          role="status"
          className="rounded-2xl border border-slate-200 bg-white p-6"
        >
          <p className="text-sm text-slate-500">Cargando cierre anual…</p>
          <div
            aria-hidden="true"
            className="mt-5 grid gap-4 motion-safe:animate-pulse sm:grid-cols-3"
          >
            <div className="h-32 rounded-xl bg-emerald-50" />
            <div className="h-32 rounded-xl bg-slate-100" />
            <div className="h-32 rounded-xl bg-slate-100" />
          </div>
        </div>
      ) : (
        data && (
          <>
            <CloseoutSummaryPanel
              cashCoverage={cashCoverage}
              cashShortfall={cashShortfall}
              data={data}
              paidProgress={paidProgress}
            />

            <CloseoutOverviewGrid
              configChanged={configChanged}
              data={data}
              freezeAllowed={freezeAllowed}
              mode={mode}
              saveAgasajo={saveAgasajo}
              saving={saving}
              selected={selected}
              setConfirmFreeze={setConfirmFreeze}
              setMode={setMode}
              setSelected={setSelected}
              year={year}
            />

            <CloseoutMembersTable
              configChanged={configChanged}
              data={data}
              filtered={filtered}
              onOpenSuspensionDetails={onOpenSuspensionDetails}
              previewDraft={previewDraft}
              search={search}
              setAmount={setAmount}
              setError={setError}
              setPayoutKey={setPayoutKey}
              setPayoutMember={setPayoutMember}
              setProofFile={setProofFile}
              setProofPreviewUrl={setProofPreviewUrl}
              setReference={setReference}
              setSearch={setSearch}
              year={year}
            />

            <CloseoutPayoutHistory
              baseUrl={baseUrl}
              data={data}
              retryNotification={retryNotification}
              saving={saving}
              setError={setError}
              setReversalReason={setReversalReason}
              setReversing={setReversing}
            />
          </>
        )
      )}

      {confirmFreeze && data && (
        <ConfirmFreezeModal
          data={data}
          error={error}
          freeze={freeze}
          mode={mode}
          saving={saving}
          selected={selected}
          setConfirmFreeze={setConfirmFreeze}
          year={year}
        />
      )}
      {draftMember && (
        <DraftMessageModal
          draftError={draftError}
          draftLoading={draftLoading}
          draftMember={draftMember}
          draftMessage={draftMessage}
          setDraftMember={setDraftMember}
        />
      )}
      {payoutMember && (
        <RecordPayoutModal
          amount={amount}
          debtReviewed={debtReviewed}
          error={error}
          messageBreakdown={messageBreakdown}
          messagePreview={messagePreview}
          method={method}
          payoutMember={payoutMember}
          previewMessage={previewMessage}
          proofFile={proofFile}
          proofPreviewUrl={proofPreviewUrl}
          record={record}
          reference={reference}
          saving={saving}
          setAmount={setAmount}
          setDebtReviewed={setDebtReviewed}
          setMethod={setMethod}
          setPayoutMember={setPayoutMember}
          setProofFile={setProofFile}
          setProofPreviewUrl={setProofPreviewUrl}
          setReference={setReference}
        />
      )}
      {reversing && (
        <ReversePayoutModal
          cashRestored={cashRestored}
          error={error}
          reversalReason={reversalReason}
          reverse={reverse}
          reversing={reversing}
          saving={saving}
          setCashRestored={setCashRestored}
          setReversalReason={setReversalReason}
          setReversing={setReversing}
        />
      )}
    </section>
  );
}
