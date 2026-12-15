"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { buildMemberLedgers, cycleNextStep, nextMemberToPay, type CycleView, type DistributionReport, type LedgerFilter, type MemberLedger } from '@/lib/annualCycle';
import { responseOrError, fileBase64 } from './annual-closeout/closeoutShared';
import type { AgasajoMode, CloseoutMember, Payout, Closeout } from './annual-closeout/closeoutShared';
import { ReversePayoutModal } from './annual-closeout/ReversePayoutModal';
import { RecordPayoutModal } from './annual-closeout/RecordPayoutModal';
import { DraftMessageModal } from './annual-closeout/DraftMessageModal';
import { ConfirmFreezeModal } from './annual-closeout/ConfirmFreezeModal';
import { CloseoutPayoutHistory } from './annual-closeout/CloseoutPayoutHistory';
import { CloseoutOverviewGrid } from './annual-closeout/CloseoutOverviewGrid';
import { CloseoutFundsPanel } from './annual-closeout/CloseoutFundsPanel';
import { FundDebitModal } from './annual-closeout/FundDebitModal';
import { TransferDoneModal } from './annual-closeout/TransferDoneModal';
import InterestAdjustmentsModal from './InterestAdjustmentsModal';
import { CycleJourney, type JourneyStep } from './annual-cycle/CycleJourney';
import { CycleTotalsHero } from './annual-cycle/CycleTotalsHero';
import { InterestFlowPanel } from './annual-cycle/InterestFlowPanel';
import { MemberLedgerList } from './annual-cycle/MemberLedgerList';
import { MemberLedgerDrawer } from './annual-cycle/MemberLedgerDrawer';
import { CapitalYearPanel } from './annual-cycle/CapitalYearPanel';
import { RewardsPanel } from './annual-cycle/RewardsPanel';
import { coveragePayload, money as capitalMoney, type rewardsPayload } from '@/lib/closeoutCapital';

/**
 * Cierre del ciclo: un solo lugar, en cuatro pasos, para entender el reparto de intereses,
 * revisar el recibo de cada socio, aprobar y entregar. Todo el estado y las acciones con
 * dinero viven aquí; los paneles de annual-cycle/ solo pintan.
 */
export default function AnnualCloseoutTab({ groupId, cycleYear, onOpenSuspensionDetails, showInterest = true }: { groupId: string; cycleYear?: number; onOpenSuspensionDetails?: (memberId: string) => void; showInterest?: boolean }) {
  const year = cycleYear ?? new Date().getFullYear();
  const [data, setData] = useState<Closeout | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<AgasajoMode>("none");
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<CycleView | null>(null);
  const [filter, setFilter] = useState<LedgerFilter>("all");
  const [ledgerMemberId, setLedgerMemberId] = useState<string | null>(null);
  const [report, setReport] = useState<DistributionReport | null>(null);
  const [reportLoading, setReportLoading] = useState(showInterest);
  const [interestMode, setInterestMode] = useState<"current" | "future">("current");
  const [adjustmentsOpen, setAdjustmentsOpen] = useState(false);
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
  const [messageBreakdown, setMessageBreakdown] = useState<{ fee: number; interest: number; agasajo: number; extra?: number; reward?: number; recovery?: number; remainingAfter: number } | null>(null);
  const [draftMember, setDraftMember] = useState<CloseoutMember | null>(null);
  const [draftMessage, setDraftMessage] = useState("");
  const [draftError, setDraftError] = useState("");
  const [draftLoading, setDraftLoading] = useState(false);
  const [reversing, setReversing] = useState<Payout | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const [cashRestored, setCashRestored] = useState(false);
  const [confirmFreeze, setConfirmFreeze] = useState(false);
  // Fondo del cierre (docs/fondo-del-cierre.md): «Descontar» y «Ya le transferí».
  const [fundOwner, setFundOwner] = useState<CloseoutMember | null>(null);
  const [transferMember, setTransferMember] = useState<CloseoutMember | null>(null);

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

  const loadReport = useCallback(async () => {
    if (!showInterest) return;
    setReportLoading(true);
    try {
      setReport(await responseOrError(fetch(`/api/admin/charges/group/${groupId}/distribution/${year}`, { cache: "no-store" })));
    } catch {
      setReport(null);
    } finally {
      setReportLoading(false);
    }
  }, [groupId, year, showInterest]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void loadReport();
  }, [loadReport]);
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
      void loadReport();
    };
    window.addEventListener("interest-simulation-adjustments-changed", refresh);
    return () =>
      window.removeEventListener(
        "interest-simulation-adjustments-changed",
        refresh,
      );
  }, [load, loadReport]);

  const ledgers = useMemo(
    () => (data ? buildMemberLedgers(data, report?.current ?? null) : []),
    [data, report],
  );
  const ledgerMember = ledgers.find((member) => member.userId === ledgerMemberId) ?? null;
  const configChanged =
    data &&
    (mode !== data.mode ||
      [...selected].sort().join("|") !==
        [...data.selectedUserIds].sort().join("|"));
  const freezeAllowed = new Date() >= new Date(year, 11, 1);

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

  const saveRewards = (body: ReturnType<typeof rewardsPayload>) =>
    run(
      () => responseOrError(fetch(`${baseUrl}/rewards`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })),
      "Premios guardados",
    );

  const saveCoverage = (coverage: Record<string, number>) =>
    run(
      () => responseOrError(fetch(`${baseUrl}/coverage`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(coveragePayload(coverage)) })),
      "Cobertura guardada",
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

  const preparePayout = (member: CloseoutMember) => {
    setPayoutMember(member);
    setPayoutKey(crypto.randomUUID());
    setAmount(member.remaining.toFixed(2));
    setReference("");
    setProofFile(null);
    setProofPreviewUrl("");
    setError("");
  };

  const next = data ? cycleNextStep(data, { year, configChanged: !!configChanged, freezeAllowed }) : null;
  const capital = data?.capital ?? null;
  const policy = report?.current.policy ?? { thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50 };
  const defaultView: CycleView = data?.status === "frozen" ? "members" : capital ? "capital" : showInterest ? "interest" : "members";
  const activeView = view ?? defaultView;
  const deliveredCount = data ? data.members.filter((member) => member.paymentStatus === "paid").length : 0;
  const owedCount = data ? data.members.filter((member) => member.paymentStatus !== "none").length : 0;
  const steps: JourneyStep[] = data ? [
    ...(capital ? [{
      view: "capital" as const,
      title: "El interés del año",
      short: "Interés",
      caption: `Se ganaron ${capitalMoney(capital.totalEarned)}`,
      done: true,
    }, {
      view: "rewards" as const,
      title: "Premios",
      short: "Premios",
      caption: capital.rewardPercent <= 0 ? "Sin premios" : capital.rewards.error ? "Falta elegir" : `${capitalMoney(capital.pool)} repartidos`,
      done: capital.rewardPercent <= 0 || !capital.rewards.error,
    }] : showInterest ? [{
      view: "interest" as const,
      title: "Cómo se reparte el interés",
      short: "Interés",
      caption: report ? `Se ganaron $${report.current.totalInterest.toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Las reglas, con tus números",
      done: true,
    }] : []),
    { view: "members", title: "Recibo de cada socio", short: "Recibos", caption: `${data.members.length} socios`, done: data.status === "frozen" },
    { view: "approval", title: "Agasajo y aprobación", short: "Aprobar", caption: data.status === "frozen" ? "Aprobado" : freezeAllowed ? "Listo para aprobar" : "Desde diciembre", done: data.status === "frozen" },
    { view: "deliveries", title: "Fondo y entregas", short: "Entregas", caption: data.status === "frozen" ? `${deliveredCount} de ${owedCount} entregados` : "Tras aprobar", done: data.status === "frozen" && data.totals.remaining <= 0.009 },
  ] : [];

  const runNextAction = () => {
    if (!data || !next) return;
    if (next.action === "save-agasajo") { setView("approval"); void saveAgasajo(); }
    else if (next.action === "members") setView("members");
    else if (next.action === "rewards") setView("rewards");
    else if (next.action === "approve") setView("approval");
    else if (next.action === "deliveries") setView("deliveries");
    else if (next.action === "deliver") {
      const member = nextMemberToPay(data.members);
      setView("members");
      if (member) setLedgerMemberId(member.userId);
    }
  };

  return (
    <section
      className="mx-auto flex max-w-6xl flex-col gap-4 pb-10 text-slate-800 sm:gap-5"
      aria-labelledby="closeout-title"
    >
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="sr-only sm:not-sr-only">
          <h2 id="closeout-title" className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Cierre del ciclo {year}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-500">
            Cuánto le toca a cada socio, por qué, y el registro de lo que ya se le entregó.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {data && (
            <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${data.status === "draft" ? "bg-slate-200/70 text-slate-600" : "bg-emerald-100 text-emerald-800"}`}>
              <span className={`size-1.5 rounded-full ${data.status === "draft" ? "bg-slate-400" : "bg-emerald-600"}`} />
              {data.status === "draft" ? "Borrador" : "Aprobado"}
            </span>
          )}
          <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600">
            <CalendarDays size={14} aria-hidden="true" /> Ene–Dic {year}
          </span>
        </div>
      </header>

      {error && !payoutMember && !reversing && !confirmFreeze && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
          {error}
        </p>
      )}
      {loading ? (
        <div role="status" className="rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-sm text-slate-500">Cargando el cierre…</p>
          <div aria-hidden="true" className="mt-5 grid gap-4 motion-safe:animate-pulse sm:grid-cols-3">
            <div className="h-24 rounded-xl bg-emerald-50" />
            <div className="h-24 rounded-xl bg-slate-100" />
            <div className="h-24 rounded-xl bg-slate-100" />
          </div>
        </div>
      ) : (
        data && next && (
          <>
            <CycleJourney steps={steps} view={activeView} onView={setView} next={next} onAction={runNextAction} busy={saving} />
            <div className="order-last sm:order-none"><CycleTotalsHero data={data} year={year} /></div>

            {activeView === "capital" && capital && (
              <CapitalYearPanel key={capital.ventures.map((v) => `${v.key}:${v.covered}`).join('|')} capital={capital} policy={policy} frozen={data.status === "frozen"} saving={saving}
                onSaveCoverage={(coverage) => void saveCoverage(coverage)} onNext={() => setView("rewards")} />
            )}
            {activeView === "rewards" && capital && (
              <RewardsPanel key={JSON.stringify([capital.rewards.mode, capital.rewards.winners])} capital={capital} frozen={data.status === "frozen"} saving={saving}
                onSave={(body) => void saveRewards(body)} onNext={() => setView("members")} />
            )}
            {activeView === "interest" && showInterest && !capital && (
              <InterestFlowPanel
                report={report}
                loading={reportLoading}
                mode={interestMode}
                setMode={setInterestMode}
                onAdjust={() => setAdjustmentsOpen(true)}
                onSeeMembers={() => setView("members")}
              />
            )}
            {activeView === "members" && (
              <MemberLedgerList
                members={ledgers}
                filter={filter}
                setFilter={setFilter}
                search={search}
                setSearch={setSearch}
                onOpen={(member) => setLedgerMemberId(member.userId)}
                frozen={data.status === "frozen"}
              />
            )}
            {activeView === "approval" && (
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
            )}
            {activeView === "deliveries" && data.status === "frozen" && (
              <CloseoutFundsPanel data={data} saving={saving} onDebit={setFundOwner} onTransfer={setTransferMember} />
            )}
            {activeView === "deliveries" && (
              <CloseoutPayoutHistory
                baseUrl={baseUrl}
                data={data}
                retryNotification={retryNotification}
                saving={saving}
                setError={setError}
                setReversalReason={setReversalReason}
                setReversing={setReversing}
              />
            )}
          </>
        )
      )}

      {ledgerMember && data && (
        <MemberLedgerDrawer
          member={ledgerMember}
          payouts={data.payouts}
          frozen={data.status === "frozen"}
          onClose={() => setLedgerMemberId(null)}
          onPrepare={(member: MemberLedger) => { const original = data.members.find((m) => m.userId === member.userId); if (original) preparePayout(original); }}
          onPreviewDraft={(member: MemberLedger) => { const original = data.members.find((m) => m.userId === member.userId); if (original) void previewDraft(original); }}
          onOpenSuspensionDetails={onOpenSuspensionDetails}
          thresholdPercent={policy.thresholdPercent}
        />
      )}
      {showInterest && (
        <InterestAdjustmentsModal isOpen={adjustmentsOpen} onClose={() => setAdjustmentsOpen(false)} groupId={groupId} year={year} />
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
      {fundOwner && data && (
        <FundDebitModal baseUrl={baseUrl} owner={fundOwner} members={data.members} onClose={() => setFundOwner(null)}
          onDone={() => run(async () => undefined, "Descontado del fondo").then(() => undefined)} />
      )}
      {transferMember && (
        <TransferDoneModal baseUrl={baseUrl} member={transferMember} onClose={() => setTransferMember(null)}
          onDone={() => run(async () => undefined, "Transferencia registrada").then(() => undefined)} />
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
