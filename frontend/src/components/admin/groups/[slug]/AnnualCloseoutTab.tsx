"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  CheckCircle2,
  Gift,
  History,
  LockKeyhole,
  Paperclip,
  RotateCcw,
  Send,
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
      className="mx-auto max-w-7xl space-y-5 pb-10 text-slate-800"
      aria-labelledby="closeout-title"
    >
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-700">
            Libro de devoluciones · {year}
          </p>
          <h2
            id="closeout-title"
            className="mt-2 text-3xl font-black tracking-tight"
          >
            Cierre anual
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Lo que corresponde a cada socio y lo que realmente se le ha
            entregado. Mientras sea borrador, el interés coincide con «Con lo
            cobrado» del reparto anual, incluidos sus ajustes; no incluye el
            interés pendiente de la proyección.
          </p>
        </div>
        <span className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 font-mono text-sm font-bold text-amber-950">Ene–Dic {year}</span>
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
        <p className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
          Cargando cierre…
        </p>
      ) : (
        data && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {[
                {
                  label: "Entradas registradas",
                  value: data.collectedAllTime,
                  icon: ArrowDownRight,
                  tone: "text-sky-700",
                },
                {
                  label: "Por devolver",
                  value: data.totals.entitlement,
                  icon: Wallet,
                  tone: "text-slate-800",
                },
                {
                  label: "Ya entregado",
                  value: data.totals.paid,
                  icon: CheckCircle2,
                  tone: "text-emerald-700",
                },
                {
                  label: "Aún pendiente",
                  value: data.totals.remaining,
                  icon: History,
                  tone: "text-amber-700",
                },
                {
                  label: "Efectivo disponible",
                  value: data.cashAvailable,
                  icon: ArrowDownRight,
                  tone: "text-sky-700",
                },
              ].map(({ label, value, icon: Icon, tone }) => (
                <div
                  key={label}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-slate-500">
                    <Icon size={15} />
                    {label}
                  </div>
                  <p
                    className={`mt-2 font-mono text-2xl font-bold tabular-nums ${tone}`}
                  >
                    {money(value)}
                  </p>
                </div>
              ))}
            </div>

            {data.totals.remaining > data.cashAvailable + 0.009 && (
              <p className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">
                Efectivo insuficiente para entregas: faltan {money(data.totals.remaining - data.cashAvailable)}.
              </p>
            )}

            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
              <div className="flex items-start gap-3">
                <Gift className="mt-0.5 shrink-0 text-amber-700" size={20} />
                <div>
                  <h3 className="font-black text-amber-950">
                    ¿Se devolverá el agasajo?
                  </h3>
                  <p className="mt-1 text-sm text-amber-900">
                    Elige si se incorpora al saldo de todos los socios o solo de
                    algunos. Guardar esta decisión no registra una salida de
                    dinero.
                  </p>
                </div>
              </div>
              <div
                className="mt-4 flex flex-wrap gap-2"
                role="group"
                aria-label="Devolución de agasajo"
              >
                {(
                  [
                    ["none", "No devolver"],
                    ["all", "Devolver a todos"],
                    ["selected", "Elegir socios"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    disabled={data.status === "frozen"}
                    aria-pressed={mode === value}
                    onClick={() => setMode(value)}
                    className={`rounded-lg border px-3 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-amber-700 disabled:cursor-not-allowed disabled:opacity-60 ${mode === value ? "border-amber-700 bg-amber-900 text-white" : "border-amber-300 bg-white text-amber-950 hover:border-amber-600"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {mode === "selected" && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-white p-3">
                  <p className="mb-2 text-xs font-bold text-slate-600">
                    Marca a quienes se les devolvería el agasajo:
                  </p>
                  <div className="grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                    {data.members
                      .filter((member) => member.agasajoEligible > 0)
                      .map((member) => (
                        <label
                          key={member.userId}
                          className="flex items-center gap-2 rounded-md px-2 py-1 text-sm text-slate-800 hover:bg-amber-50"
                        >
                          <input
                            type="checkbox"
                            disabled={data.status === "frozen"}
                            checked={selected.includes(member.userId)}
                            onChange={() =>
                              setSelected((current) =>
                                current.includes(member.userId)
                                  ? current.filter((id) => id !== member.userId)
                                  : [...current, member.userId],
                              )
                            }
                            className="accent-amber-700"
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
              {data.status === "draft" && (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={
                      saving ||
                      !configChanged ||
                      (mode === "selected" && selected.length === 0)
                    }
                    onClick={() => void saveAgasajo()}
                    className="rounded-lg bg-amber-800 px-4 py-2 text-sm font-bold text-white hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Guardar criterio
                  </button>
                  {configChanged && (
                    <span className="text-xs font-semibold text-amber-900">
                      La vista previa cambiará al guardar.
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="flex items-center gap-2 text-sm font-black text-slate-900">
                  <LockKeyhole size={16} />
                  {data.status === "frozen"
                    ? data.totals.remaining <= 0.009
                      ? "Liquidado"
                      : data.totals.paid > 0
                        ? "Entregas en curso"
                        : "Cierre aprobado"
                    : "Vista previa, aún no pagadera"}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {data.status === "frozen"
                    ? "Los importes quedaron fijados. Cada entrega confirmada descuenta el efectivo disponible."
                    : "Antes de pagar, revisa el reparto, el agasajo y el efectivo. La aprobación fija los importes por socio; cobros posteriores no cambian este cierre."}
                </p>
              </div>
              {data.status === "draft" && (
                <button
                  type="button"
                  disabled={saving || !freezeAllowed || !!configChanged}
                  onClick={() => setConfirmFreeze(true)}
                  className="shrink-0 rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Aprobar cierre
                </button>
              )}
              {data.status === "draft" && !freezeAllowed && (
                <span className="text-xs font-semibold text-slate-500">
                  Disponible desde diciembre de {year}
                </span>
              )}
            </div>

            {data.status === "draft" && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
                <p className="text-sm font-black text-emerald-950">Consulta cómo será la entrega</p>
                <p className="mt-1 text-sm text-emerald-900">Abre la simulación de un socio en la tabla para ver su reparto y el mensaje previsto. Las cifras pueden cambiar hasta la aprobación del cierre; esta consulta no registra pagos ni envía mensajes.</p>
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-black text-slate-900">Saldo por socio</h3>
                  <p className="mt-1 text-xs text-slate-600">Cuotas + interés cobrado + agasajo autorizado − entregas</p>
                </div>
                <input
                  aria-label="Buscar socio"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar socio"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-2 focus:outline-emerald-600 sm:w-64"
                />
              </div>
              {data.members.some(
                (member) => member.outstandingDebt > 0.009,
              ) && (
                <p className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs font-semibold text-amber-950">
                  Hay socios con deudas pendientes. Revísalas antes de entregar.
                </p>
              )}
              {data.members.some((member) => (member.suspensionWithheld || 0) > 0) && (
                <p className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs font-semibold text-amber-950">
                  Suspendidos: 50 % del interés asignado; la mitad retenida va a activos elegibles. Cuotas y agasajo sin reducción.
                </p>
              )}
              <div className="overflow-x-auto">
                <table className="min-w-[850px] w-full text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] font-black uppercase tracking-wider text-slate-500">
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
                        className={`border-t border-slate-100 ${member.status === 'suspended' ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-slate-50/70'}`}
                      >
                        <td className="p-3 pl-5 font-semibold text-slate-900">
                          {member.fullName}
                          <span className={`block text-[11px] ${member.status === 'suspended' ? 'font-bold text-rose-700' : 'font-normal text-slate-500'}`}>
                            {member.status === "suspended" ? "Suspendido" : member.status === "active" ? "Activo" : member.status}
                          </span>
                          {member.status === 'suspended' && onOpenSuspensionDetails && <button type="button" onClick={() => onOpenSuspensionDetails(member.userId)} className="mt-1 rounded-lg px-2 py-1 text-xs font-bold text-rose-800 underline underline-offset-2 hover:bg-rose-100">Ver detalle de suspensión</button>}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums">
                          {money(member.feeRefund)}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums">
                          {money(member.interestRefund)}
                          {member.status === "suspended" && member.suspensionWithheld !== undefined && (
                            <span className="mt-1 block font-sans text-[11px] font-semibold text-amber-800">
                              50 % aplicado · −{money(member.suspensionWithheld)}
                            </span>
                          )}
                          {(member.suspensionRedistribution || 0) > 0 && (
                            <span className="mt-1 block font-sans text-[11px] font-semibold text-emerald-700">
                              +{money(member.suspensionRedistribution!)} de suspendidos
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums">
                          {money(member.agasajoRefund)}
                        </td>
                        <td className="p-3 text-right font-mono font-bold tabular-nums">
                          {money(member.entitlement)}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums">
                          {money(member.paid)}
                        </td>
                        <td className="p-3 text-right font-mono font-bold tabular-nums text-amber-800">
                          {money(member.remaining)}
                        </td>
                        <td className="p-3 pr-5 text-right">
                          <span
                            className={`block text-xs font-bold ${member.paymentStatus === "paid" ? "text-emerald-700" : "text-slate-600"}`}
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
                              className="mt-1 text-xs font-bold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
                            >
                              Preparar entrega
                            </button>
                          )}
                          {data.status === "draft" && member.remaining > 0 && (
                            <button
                              type="button"
                              disabled={!!configChanged}
                              onClick={() => void previewDraft(member)}
                              className="mt-1 text-xs font-bold text-emerald-700 underline underline-offset-2 hover:text-emerald-900 disabled:opacity-40"
                            >
                              Ver simulación
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filtered.length === 0 && (
                <p className="p-6 text-sm text-slate-500">
                  No hay socios que coincidan con la búsqueda.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center gap-2">
                <History size={17} className="text-slate-600" />
                <h3 className="font-black">Historial de entregas</h3>
              </div>
              {data.payouts.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Todavía no hay entregas registradas.
                </p>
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
                          <p className={`text-xs font-bold ${payout.correctionStatus === "sent" ? "text-emerald-700" : payout.correctionStatus === "failed" ? "text-rose-700" : "text-amber-700"}`}>
                            Corrección al socio: {payout.correctionStatus === "sent" ? "enviada" : payout.correctionStatus === "failed" ? "fallida" : "pendiente"}{payout.correctionError && ` · ${payout.correctionError}`}
                          </p>
                        )}
                        {payout.notificationStatus && (
                          <p className={`mt-1 text-xs font-bold ${payout.notificationStatus === "sent" ? "text-emerald-700" : payout.notificationStatus === "failed" ? "text-rose-700" : "text-amber-700"}`}>
                            {payout.notificationStatus === "sent" ? "Aviso enviado por WhatsApp" : payout.notificationStatus === "failed" ? `Aviso fallido${payout.notificationError ? `: ${payout.notificationError}` : ""}` : "Aviso pendiente de envío"}
                            {payout.notificationSentAt && ` · ${new Date(payout.notificationSentAt).toLocaleString("es-EC")}`}
                            {payout.notificationAttempts > 0 && ` · ${payout.notificationAttempts} ${payout.notificationAttempts === 1 ? "intento" : "intentos"}`}
                          </p>
                        )}
                        {payout.notificationMessage && (
                          <details className="mt-1 text-xs text-slate-700">
                            <summary className="cursor-pointer font-bold text-emerald-800">Ver mensaje registrado</summary>
                            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-sans leading-relaxed">{payout.notificationMessage}</pre>
                          </details>
                        )}
                        {payout.attempts?.length > 0 && (
                          <details className="mt-1 text-xs text-slate-700">
                            <summary className="cursor-pointer font-bold text-slate-700">Historial de envíos</summary>
                            <ol className="mt-2 space-y-1 border-l-2 border-slate-200 pl-3">
                              {payout.attempts.map((attempt) => (
                                <li key={attempt.id}>
                                  {new Date(attempt.createdAt).toLocaleString("es-EC")} · {attempt.phone} · {attempt.status === "sent" ? "Enviado" : attempt.status === "queued" ? "En cola" : "Fallido"}{attempt.error && ` · ${attempt.error}`}
                                </li>
                              ))}
                            </ol>
                          </details>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                      {payout.proofId && (
                        <a href={`${baseUrl}/payouts/${payout.id}/proof`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs font-bold text-sky-700 hover:underline">
                          <Paperclip size={13} /> Ver comprobante
                        </a>
                      )}
                      {!payout.reversedAt && payout.notificationStatus === "failed" && (
                        <button type="button" disabled={saving} onClick={() => void retryNotification(payout)} className="flex items-center gap-1 text-xs font-bold text-amber-800 hover:underline disabled:opacity-50">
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
                <p className="text-xs font-black uppercase tracking-wider text-emerald-700">Cierre anual · simulación</p>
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
            <p className="mt-5 text-sm font-bold text-slate-900">Mensaje de ejemplo para el socio</p>
            {draftLoading && <p className="mt-2 text-sm text-slate-600">Preparando mensaje…</p>}
            {draftError && <p role="alert" className="mt-2 text-sm font-semibold text-rose-700">{draftError}</p>}
            {draftMessage && <pre className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-sans text-sm leading-relaxed text-slate-800">{draftMessage}</pre>}
            <p className="mt-4 text-xs text-slate-600">Esta simulación no registra dinero, no adjunta comprobantes y no envía WhatsApp. La aprobación del cierre estará disponible desde diciembre de {year}.</p>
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
                Interés antes de suspensión: <strong>{money(payoutMember.interestBeforeSuspension || 0)}</strong> · Retenido por la regla del 50 %: <strong>{money(payoutMember.suspensionWithheld)}</strong> · Interés a entregar: <strong>{money(payoutMember.interestRefund)}</strong>.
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
