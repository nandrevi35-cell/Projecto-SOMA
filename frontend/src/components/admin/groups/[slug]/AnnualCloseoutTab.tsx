"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Gift,
  History,
  LockKeyhole,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  Users,
  Wallet,
} from "lucide-react";
import SomaSelect from "@/components/ui/SomaSelect";

type AgasajoMode = "none" | "all" | "selected";
type CloseoutMember = {
  userId: string;
  fullName: string;
  status: string;
  feeRefund: number;
  interestRefund: number;
  interestBeforeSuspension?: number;
  suspensionWithheld?: number;
  suspensionRedistribution?: number;
  agasajoRefund: number;
  agasajoEligible: number;
  entitlement: number;
  paid: number;
  remaining: number;
  overpaid: number;
  outstandingDebt: number;
  phone: string | null;
  paymentStatus: "none" | "pending" | "partial" | "paid";
};
type Payout = {
  id: string;
  userId: string;
  fullName: string;
  amount: number;
  feeAmount: number;
  interestAmount: number;
  agasajoAmount: number;
  paidAt: string;
  method: "cash" | "transfer" | "other";
  reference: string;
  reversedAt: string | null;
  reversalReason: string | null;
  proofId: string | null;
  notificationStatus: "queued" | "sent" | "failed" | null;
  notificationError: string | null;
  notificationSentAt: string | null;
  notificationMessage: string | null;
  notificationAttempts: number;
  attempts: { id: string; phone: string; status: "queued" | "sent" | "failed"; error: string | null; createdAt: string; completedAt: string | null }[];
  correctionStatus: "queued" | "sent" | "failed" | null;
  correctionError: string | null;
};
type Closeout = {
  year: number;
  status: "draft" | "frozen";
  mode: AgasajoMode;
  selectedUserIds: string[];
  frozenAt: string | null;
  cashAvailable: number;
  collectedAllTime: number;
  totals: { entitlement: number; paid: number; remaining: number };
  members: CloseoutMember[];
  payouts: Payout[];
};

const money = (value: number) =>
  `$${value.toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const paymentLabel = {
  none: "Sin saldo",
  pending: "Pendiente",
  partial: "Parcial",
  paid: "Entregado",
};
const methodLabel = {
  cash: "Efectivo",
  transfer: "Transferencia",
  other: "Otro",
};

async function responseOrError(response: Response | Promise<Response>) {
  const resolved = await response;
  const body = await resolved.json().catch(() => ({}));
  if (!resolved.ok)
    throw new Error(
      Array.isArray(body.message)
        ? body.message.join(" · ")
        : body.message || "No se pudo completar la operación",
    );
  return body;
}

async function fileBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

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
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="grid lg:grid-cols-[1.05fr_2fr]">
                <div className="relative overflow-hidden bg-emerald-950 p-6 text-white sm:p-7">
                  <Wallet
                    size={112}
                    strokeWidth={1}
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-5 -top-4 rotate-12 text-emerald-800/40"
                  />
                  <p className="relative text-xs font-semibold uppercase tracking-widest text-emerald-200">
                    Saldo pendiente de entrega
                  </p>
                  <p className="relative mt-3 text-4xl font-semibold tracking-tight tabular-nums sm:text-[2.75rem]">
                    {money(data.totals.remaining)}
                  </p>
                  <div className="relative mt-6">
                    <div className="mb-2 flex justify-between gap-3 text-xs text-emerald-100">
                      <span>{money(data.totals.paid)} entregados</span>
                      <span>{Math.round(paidProgress)}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Progreso de entregas"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(paidProgress)}
                      className="h-1.5 overflow-hidden rounded-full bg-emerald-800"
                    >
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-[width]"
                        style={{ width: `${paidProgress}%` }}
                      />
                    </div>
                    <p className="mt-2 text-xs text-emerald-200/80">
                      Total por devolver: {money(data.totals.entitlement)}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                  {[
                    {
                      label: "Entradas registradas",
                      value: data.collectedAllTime,
                      icon: ArrowDownRight,
                      detail: "Ingresos acumulados",
                      tone: "bg-slate-100 text-slate-600",
                    },
                    {
                      label: "Ya entregado",
                      value: data.totals.paid,
                      icon: CheckCircle2,
                      detail: "Devoluciones registradas",
                      tone: "bg-emerald-50 text-emerald-700",
                    },
                    {
                      label: "Efectivo disponible",
                      value: data.cashAvailable,
                      icon: Wallet,
                      detail: "Saldo actual de caja",
                      tone: "bg-slate-100 text-slate-600",
                    },
                  ].map(({ label, value, icon: Icon, detail, tone }) => (
                    <div
                      key={label}
                      className="flex items-center gap-4 p-5 sm:block sm:p-6"
                    >
                      <span
                        className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${tone}`}
                      >
                        <Icon size={19} aria-hidden="true" />
                      </span>
                      <div>
                        <p className="text-xs font-medium text-slate-500 sm:mt-5">
                          {label}
                        </p>
                        <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">
                          {money(value)}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">{detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div
                className={`flex flex-col gap-4 border-t px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 ${cashShortfall > 0.009 ? "border-amber-100 bg-amber-50/60" : "border-emerald-100 bg-emerald-50/50"}`}
              >
                <div className="flex items-start gap-3">
                  {cashShortfall > 0.009 ? (
                    <AlertTriangle
                      size={18}
                      className="mt-0.5 shrink-0 text-amber-600"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      size={18}
                      className="mt-0.5 shrink-0 text-emerald-600"
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <p
                      className={`text-sm font-semibold ${cashShortfall > 0.009 ? "text-amber-950" : "text-emerald-950"}`}
                    >
                      {cashShortfall > 0.009 ? (
                        <>
                          Faltan {money(cashShortfall)} para cubrir las entregas
                        </>
                      ) : (
                        "Efectivo suficiente para cubrir las entregas"
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {data.status === "draft"
                        ? "Cobertura calculada con los saldos de la vista previa."
                        : "Cobertura del saldo pendiente con el efectivo actual."}
                    </p>
                  </div>
                </div>
                <div className="w-full shrink-0 sm:w-44">
                  <div className="mb-1.5 flex justify-between text-xs font-medium text-slate-600">
                    <span>Cobertura de efectivo</span>
                    <span>{Math.floor(cashCoverage)}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Cobertura de efectivo"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.floor(cashCoverage)}
                    className="h-1.5 overflow-hidden rounded-full bg-slate-200"
                  >
                    <div
                      className={`h-full rounded-full ${cashShortfall > 0.009 ? "bg-amber-500" : "bg-emerald-500"}`}
                      style={{ width: `${cashCoverage}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid items-start gap-4 lg:grid-cols-[1.6fr_1fr]">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                    <Gift size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-slate-950">
                      Devolución de agasajo
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Define a quién se incorpora este aporte en el saldo del
                      cierre.
                    </p>
                  </div>
                </div>
                <div
                  className="mt-5 grid gap-2 sm:grid-cols-3"
                  role="group"
                  aria-label="Devolución de agasajo"
                >
                  {(
                    [
                      ["none", "No devolver", "Excluir del saldo"],
                      ["all", "Devolver a todos", "Incluir a todos los socios"],
                      [
                        "selected",
                        "Elegir socios",
                        "Seleccionar beneficiarios",
                      ],
                    ] as const
                  ).map(([value, label, description]) => (
                    <button
                      key={value}
                      type="button"
                      disabled={data.status === "frozen"}
                      aria-pressed={mode === value}
                      onClick={() => setMode(value)}
                      className={`rounded-xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed ${mode === value ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600" : "border-slate-200 bg-white hover:border-slate-400 disabled:opacity-60"}`}
                    >
                      <span className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                        {label}
                        <span
                          className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${mode === value ? "border-emerald-600 bg-emerald-600" : "border-slate-300"}`}
                        >
                          {mode === value && (
                            <span className="size-1.5 rounded-full bg-white" />
                          )}
                        </span>
                      </span>
                      <span className="mt-1.5 block text-[11px] leading-relaxed text-slate-500">
                        {description}
                      </span>
                    </button>
                  ))}
                </div>
                {mode === "selected" && (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="mb-2 text-xs font-bold text-slate-600">
                      Marca a quienes se les devolvería el agasajo:
                    </p>
                    <div className="grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                      {data.members
                        .filter((member) => member.agasajoEligible > 0)
                        .map((member) => (
                          <label
                            key={member.userId}
                            className="flex items-center gap-2 rounded-md px-2 py-1 text-sm text-slate-800 hover:bg-emerald-50"
                          >
                            <input
                              type="checkbox"
                              disabled={data.status === "frozen"}
                              checked={selected.includes(member.userId)}
                              onChange={() =>
                                setSelected((current) =>
                                  current.includes(member.userId)
                                    ? current.filter(
                                        (id) => id !== member.userId,
                                      )
                                    : [...current, member.userId],
                                )
                              }
                              className="accent-emerald-700"
                            />
                            <span className="truncate">{member.fullName}</span>
                            <span className="ml-auto font-mono text-xs text-slate-500">
                              {money(member.agasajoEligible)}
                            </span>
                          </label>
                        ))}
                    </div>
                  </div>
                )}
                <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
                  Guardar este criterio actualiza el reparto; no registra una salida de dinero.
                </p>
                {data.status === "draft" && (
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      disabled={
                        saving ||
                        !configChanged ||
                        (mode === "selected" && selected.length === 0)
                      }
                      onClick={() => void saveAgasajo()}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      {saving ? "Guardando…" : "Guardar criterio"}
                    </button>
                    <span
                      className={`text-xs ${configChanged ? "font-medium text-amber-700" : "text-slate-500"}`}
                    >
                      {configChanged
                        ? "Cambios pendientes de guardar"
                        : "Criterio guardado"}
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <span
                    className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${data.status === "frozen" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}
                  >
                    <LockKeyhole size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-slate-950">
                      {data.status === "frozen"
                        ? data.totals.remaining <= 0.009
                          ? "Cierre liquidado"
                          : data.totals.paid > 0
                            ? "Entregas en curso"
                            : "Cierre aprobado"
                        : "Aprobación del cierre"}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      {data.status === "frozen"
                        ? "Los importes están fijados. Cada entrega confirmada descuenta el efectivo disponible."
                        : "Revisa el reparto y el agasajo. Al aprobar, se fijan los importes por socio; los cobros posteriores no cambian este cierre."}
                    </p>
                  </div>
                </div>
                {data.status === "draft" && (
                  <>
                    <div className="mt-4 rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
                      {configChanged
                        ? "Guarda el criterio de agasajo para continuar."
                        : !freezeAllowed
                          ? `Disponible desde diciembre de ${year}. Puedes revisar los saldos mientras tanto.`
                          : "La vista previa está disponible para revisión. Aprobar no registra una salida de dinero."}
                    </div>
                    <button
                      type="button"
                      disabled={saving || !freezeAllowed || !!configChanged}
                      onClick={() => setConfirmFreeze(true)}
                      className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      Aprobar cierre <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </>
                )}
                {data.status === "frozen" && data.frozenAt && (
                  <p className="mt-4 border-t border-slate-100 pt-4 text-xs text-slate-500">
                    Aprobado el{" "}
                    {new Date(data.frozenAt).toLocaleDateString("es-EC", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </p>
                )}
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="flex items-center gap-2 font-semibold text-slate-950">
                    Saldo por socio{" "}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                      {data.members.length}
                    </span>
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Cuotas + interés cobrado + agasajo autorizado − entregas
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-3 text-slate-400"
                  />
                  <input
                    aria-label="Buscar socio"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar socio"
                    className="min-h-10 w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm placeholder:text-slate-400 focus:outline-2 focus:outline-emerald-600"
                  />
                </div>
              </div>
              {data.status === "draft" && (
                <div className="flex flex-col gap-1 border-b border-slate-100 bg-slate-50/60 px-5 py-3 text-xs leading-relaxed text-slate-500 sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    Consulta el detalle y el mensaje previsto desde «Ver
                    resumen».
                  </span>
                  <details className="sm:text-right">
                    <summary className="cursor-pointer font-medium text-emerald-700 hover:text-emerald-900">
                      ¿Qué interés se incluye?
                    </summary>
                    <p className="mt-2 max-w-xl text-left">
                      El interés coincide con «Con lo cobrado» del reparto
                      anual, incluidos sus ajustes. No incluye el interés
                      pendiente de la proyección.
                    </p>
                  </details>
                </div>
              )}
              {data.members.some(
                (member) => member.outstandingDebt > 0.009,
              ) && (
                <p className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs font-semibold text-amber-950">
                  Hay socios con deudas pendientes. Revísalas antes de entregar.
                </p>
              )}
              {data.members.some(
                (member) => (member.suspensionWithheld || 0) > 0,
              ) && (
                <p className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs font-semibold text-amber-950">
                  La retención de interés a suspendidos se reparte entre activos
                  elegibles. Cuotas y agasajo sin reducción.
                </p>
              )}
              <p className="border-b border-slate-100 px-5 py-2 text-[11px] text-slate-500 lg:hidden">
                Desliza la tabla para consultar los importes y las acciones →
              </p>
              <div className="overflow-x-auto soma-scrollbar">
                <table className="min-w-[950px] w-full text-left text-sm">
                  <caption className="sr-only">
                    Saldos y estado de devolución por socio del ciclo {year}
                  </caption>
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="p-3 pl-5">Socio</th>
                      <th className="p-3 text-right">Cuotas</th>
                      <th className="p-3 text-right">Interés</th>
                      <th className="p-3 text-right">Agasajo</th>
                      <th className="p-3 text-right">Total</th>
                      <th className="p-3 text-right">Entregado</th>
                      <th className="p-3 text-right">Pendiente</th>
                      <th className="p-3 pr-5 text-right">Estado / acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((member) => (
                      <tr
                        key={member.userId}
                        className={`border-t border-slate-100 ${member.status === "suspended" ? "bg-rose-50/40 hover:bg-rose-50/70" : "hover:bg-slate-50/70"}`}
                      >
                        <td className="min-w-48 p-3 pl-5 font-semibold text-slate-900">
                          {member.fullName}
                          <span
                            className={`block text-[11px] ${member.status === "suspended" ? "font-bold text-rose-700" : "font-normal text-slate-500"}`}
                          >
                            {member.status === "suspended"
                              ? "Suspendido"
                              : member.status === "active"
                                ? "Activo"
                                : member.status}
                          </span>
                          {member.outstandingDebt > 0.009 && (
                            <span className="mt-1 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                              Deuda: {money(member.outstandingDebt)}
                            </span>
                          )}
                          {member.status === "suspended" &&
                            onOpenSuspensionDetails && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenSuspensionDetails(member.userId)
                                }
                                className="mt-1 rounded-lg px-2 py-1 text-xs font-bold text-rose-800 underline underline-offset-2 hover:bg-rose-100"
                              >
                                Ver detalle de suspensión
                              </button>
                            )}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {money(member.feeRefund)}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {money(member.interestRefund)}
                          {member.status === "suspended" &&
                            member.suspensionWithheld !== undefined && (
                              <span className="mt-1 block font-sans text-[11px] font-semibold text-amber-800">
                                Retención aplicada · −
                                {money(member.suspensionWithheld)}
                              </span>
                            )}
                          {(member.suspensionRedistribution || 0) > 0 && (
                            <span className="mt-1 block font-sans text-[11px] font-semibold text-emerald-700">
                              +{money(member.suspensionRedistribution!)} de
                              suspendidos
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {money(member.agasajoRefund)}
                        </td>
                        <td className="p-3 text-right font-semibold tabular-nums">
                          {money(member.entitlement)}
                        </td>
                        <td className="p-3 text-right tabular-nums">
                          {money(member.paid)}
                        </td>
                        <td className="p-3 text-right font-semibold tabular-nums text-slate-950">
                          {money(member.remaining)}
                        </td>
                        <td className="p-3 pr-5 text-right">
                          <span
                            className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${member.paymentStatus === "paid" ? "bg-emerald-50 text-emerald-700" : member.paymentStatus === "partial" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-500"}`}
                          >
                            {paymentLabel[member.paymentStatus]}
                          </span>
                          {data.status === "frozen" && member.remaining > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayoutMember(member);
                                setPayoutKey(crypto.randomUUID());
                                setAmount(member.remaining.toFixed(2));
                                setReference("");
                                setProofFile(null);
                                setProofPreviewUrl("");
                                setError("");
                              }}
                              className="mt-2 block w-full rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-700"
                            >
                              Preparar entrega
                            </button>
                          )}
                          {data.status === "draft" && member.remaining > 0 && (
                            <button
                              type="button"
                              disabled={!!configChanged}
                              onClick={() => void previewDraft(member)}
                              className="mt-2 block w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              Ver resumen
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filtered.length === 0 && (
                <div className="flex flex-col items-center gap-2 p-8 text-center">
                  <Users
                    size={24}
                    aria-hidden="true"
                    className="text-slate-300"
                  />
                  <p className="text-sm font-medium text-slate-700">
                    {data.members.length
                      ? "No se encontraron socios"
                      : "No hay socios en este cierre"}
                  </p>
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Limpiar búsqueda
                    </button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-[11px] text-slate-500">
                <span>
                  {filtered.length} de {data.members.length} socios
                </span>
                <span>
                  {data.status === "draft"
                    ? "Vista previa · los importes pueden cambiar hasta la aprobación"
                    : "Importes fijados al aprobar el cierre"}
                </span>
              </div>
            </div>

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
                          {methodLabel[payout.method]} · {payout.reference}
                        </p>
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
                            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-sans leading-relaxed">
                              {payout.notificationMessage}
                            </pre>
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
                        {!payout.reversedAt &&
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
          </>
        )
      )}

      {confirmFreeze && data && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="freeze-title"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
            <h3 id="freeze-title" className="text-xl font-black">
              Aprobar cierre de {year}
            </h3>
            <p className="text-sm text-slate-700">
              Se fijarán los saldos de {data.members.length} socios por un total
              de <strong>{money(data.totals.entitlement)}</strong>. Agasajo:{" "}
              <strong>
                {mode === "all"
                  ? "todos"
                  : mode === "selected"
                    ? `${selected.length} socios`
                    : "sin devolución"}
              </strong>
              . Después no podrás cambiar el criterio de este cierre.
            </p>
            <p className="rounded-lg bg-amber-50 p-3 text-xs font-semibold text-amber-900">
              Aprobar todavía no entrega dinero ni modifica la caja.
            </p>
            {error && (
              <p role="alert" className="text-xs font-bold text-rose-700">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmFreeze(false)}
                className="rounded-lg px-4 py-2 text-sm font-bold text-slate-700"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  if (await freeze()) setConfirmFreeze(false);
                }}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              >
                Confirmar aprobación
              </button>
            </div>
          </div>
        </div>
      )}
      {draftMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="draft-preview-title">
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
            {draftMessage && <pre className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-sans text-sm leading-relaxed text-slate-800">{draftMessage}</pre>}
            <p className="mt-4 text-xs text-slate-600">Vista previa: no registra dinero ni envía mensajes.</p>
          </div>
        </div>
      )}
      {payoutMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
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
                {messagePreview && <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-white p-3 font-sans text-xs leading-relaxed text-slate-800">{messagePreview}</pre>}
                {messageBreakdown && <p className="mt-2 font-semibold">Esta entrega: cuotas {money(messageBreakdown.fee)} · interés {money(messageBreakdown.interest)} · agasajo {money(messageBreakdown.agasajo)}. Restará {money(messageBreakdown.remainingAfter)}.</p>}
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
      )}
      {reversing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reverse-title"
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void reverse();
            }}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div>
              <h3 id="reverse-title" className="text-xl font-black">
                Revertir entrega
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                {reversing.fullName} · {money(reversing.amount)}. El registro
                permanecerá en el historial.
              </p>
            </div>
            <label className="block text-sm font-bold">
              Motivo
              <input
                required
                value={reversalReason}
                onChange={(event) => setReversalReason(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-xs font-semibold text-rose-900">
              <input
                type="checkbox"
                required
                checked={cashRestored}
                onChange={(event) => setCashRestored(event.target.checked)}
                className="mt-0.5 accent-rose-700"
              />
              <span>
                Confirmo que esta entrega no ocurrió o que el dinero regresó al
                grupo. La reversión restaurará ese importe en caja.
              </span>
            </label>
            {error && (
              <p role="alert" className="text-xs font-bold text-rose-700">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReversing(null)}
                className="rounded-lg px-4 py-2 text-sm font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              >
                Confirmar reversión
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
