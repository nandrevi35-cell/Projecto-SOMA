"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import SomaSelect from "@/components/ui/SomaSelect";
import AdminSidebar from "@/components/admin/Sidebar";
import MobileDisclosure from "@/components/ui/MobileDisclosure";

interface ProposedAllocation {
  chargeId: string;
  amount: number;
  fine: number;
}

interface ReceiptReviewRow {
  intake_id: string;
  phone: string;
  caption: string | null;
  mimetype: string;
  received_at: string;
  processed_at: string | null;
  voucher_id: string | null;
  dismissed_at: string | null;
  dismissed_by: string | null;
  voucher_source: string | null;
  voucher_created_at: string | null;
  phone_match_count: number | null;
  matched_group_id: string | null;
  receipt_type: string | null;
  confidence_score: string | null;
  parsed_amount: string | null;
  parsed_date: string | null;
  parsed_bank_name: string | null;
  parsed_transaction_id: string | null;
  allocation_strategy: string | null;
  proposed_allocations: ProposedAllocation[] | null;
  leftover_amount: string | null;
  matched_first_name: string | null;
  matched_last_name: string | null;
  matched_full_name?: string | null;
  matched_group_name: string | null;
  diagnosis: ReceiptDiagnosis | null;
  auto_apply_reason: string | null;
  diagnostic_events: DiagnosticEvent[] | null;
  raw_ocr_text: string | null;
  reviewed_cause: string | null;
  reviewed_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
}

interface ReceiptDiagnosis {
  category: string;
  code: string;
  summary: string;
  action: string;
  evidence: Record<string, boolean | number | string | null>;
}

interface DiagnosticEvent {
  stage: string;
  outcome: string;
  reasonCode: string;
  createdAt: string;
  evidence?: { note?: string };
}

interface WindowMetrics {
  ingested: number;
  autoApplied: number;
  manual: number;
  pending: number;
  unidentified: number;
  duplicates: number;
  /** Capturas de SOMA descartadas solas (no eran pagos). Falta en backends anteriores. */
  notReceipts?: number;
  unreadable: number;
  allocationReview: number;
  operational: number;
  systemFailures: number;
}
interface HealthMetrics {
  last24h: WindowMetrics;
  last7d: WindowMetrics;
}

interface Calibration {
  windowDays: number;
  resolved: number;
  autoApplied: number;
  manual: number;
  coverage: number | null;
  proposalAccuracy: { eligible: number; matched: number; rate: number | null };
}

type Outcome = {
  label: string;
  tone: "green" | "blue" | "amber" | "rose" | "slate";
};

// Desenlace real de cada comprobante (ya no es solo "modo sombra": la autonomía aplica
// pagos de verdad). Se deriva de las columnas del intake + el voucher asociado.
function outcomeOf(row: ReceiptReviewRow): Outcome {
  if (row.voucher_source === "auto_applied")
    return { label: "Auto-aplicado", tone: "green" };
  if (row.voucher_id) return { label: "Registrado a mano", tone: "blue" };
  if (row.dismissed_by === "auto") return { label: "Duplicado", tone: "slate" };
  if (row.dismissed_at) return { label: "Descartado", tone: "slate" };
  if (row.diagnosis?.category === "not_incoming")
    return { label: "No es un pago", tone: "slate" };
  if (row.diagnosis?.category === "system")
    return { label: "Fallo técnico", tone: "rose" };
  if (row.phone_match_count === 1) return { label: "Pendiente", tone: "amber" };
  return { label: "Sin identificar", tone: "rose" };
}

const TONE_CLASSES: Record<Outcome["tone"], string> = {
  green: "bg-emerald-50 text-emerald-700",
  blue: "bg-blue-50 text-blue-700",
  amber: "bg-amber-50 text-amber-700",
  rose: "bg-rose-50 text-rose-700",
  slate: "bg-slate-100 text-slate-600",
};

const CAUSE_LABELS: Record<string, { label: string; tone: string }> = {
  none: {
    label: "Sin anomalía detectada",
    tone: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  duplicate: {
    label: "Duplicado verificado",
    tone: "bg-slate-100 text-slate-700 border-slate-200",
  },
  not_incoming: {
    label: "No es un ingreso",
    tone: "bg-indigo-50 text-indigo-800 border-indigo-200",
  },
  identity: {
    label: "Identidad por resolver",
    tone: "bg-rose-50 text-rose-800 border-rose-200",
  },
  extraction: {
    label: "Extracción por revisar",
    tone: "bg-sky-50 text-sky-800 border-sky-200",
  },
  allocation: {
    label: "Asignación por revisar",
    tone: "bg-amber-50 text-amber-800 border-amber-200",
  },
  document_review: {
    label: "Documento por verificar",
    tone: "bg-orange-50 text-orange-800 border-orange-200",
  },
  operational: {
    label: "Límite operativo",
    tone: "bg-violet-50 text-violet-800 border-violet-200",
  },
  system: {
    label: "Fallo del sistema",
    tone: "bg-red-50 text-red-800 border-red-200",
  },
  legacy: {
    label: "Sin diagnóstico histórico",
    tone: "bg-slate-50 text-slate-500 border-slate-200",
  },
};

function causeOf(row: ReceiptReviewRow) {
  return (
    CAUSE_LABELS[row.diagnosis?.category || "legacy"] || CAUSE_LABELS.legacy
  );
}

const REVIEW_CHOICES = [
  ["document_quality", "Calidad del documento"],
  ["unsupported_format", "Formato no soportado por SOMA"],
  ["identity_resolution", "Identidad o grupo ambiguo"],
  ["allocation_rule", "Regla de asignación insuficiente"],
  ["configuration_limit", "Límite o configuración"],
  ["system_failure", "Fallo técnico de SOMA"],
  ["not_a_payment", "No era un pago entrante"],
  ["duplicate", "Comprobante duplicado"],
  ["other", "Otra causa verificada"],
] as const;

function DiagnosisDetail({
  row,
  onSaved,
}: {
  row: ReceiptReviewRow;
  onSaved: () => void;
}) {
  const diagnosis = row.diagnosis;
  const observed = (key: string) =>
    diagnosis?.evidence[key] === true
      ? "Sí"
      : diagnosis?.evidence[key] === false
        ? "No"
        : "No evaluado";
  const [cause, setCause] = useState(row.reviewed_cause || "");
  const [note, setNote] = useState(row.reviewed_note || "");
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [confirmRetry, setConfirmRetry] = useState(false);
  const retryCancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirmRetry) retryCancelRef.current?.focus(); }, [confirmRetry]);
  const [saveError, setSaveError] = useState("");
  const save = async () => {
    if (!cause) return;
    setSaving(true);
    setSaveError("");
    try {
      const response = await fetch(
        `/api/admin/receipt-review/${row.intake_id}/diagnosis`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cause, note }),
        },
      );
      if (!response.ok) throw new Error("save");
      onSaved();
    } catch {
      setSaveError("No se pudo guardar la clasificación.");
    } finally {
      setSaving(false);
    }
  };
  const retryOcr = async () => {
    setConfirmRetry(false);
    setRetrying(true);
    setSaveError("");
    try {
      const response = await fetch(
        `/api/admin/receipt-review/${row.intake_id}/retry-processing`,
        { method: "POST" },
      );
      if (!response.ok) throw new Error("retry");
      onSaved();
    } catch {
      setSaveError(
        "No se pudo reintentar el procesamiento. El comprobante continúa pendiente de revisión.",
      );
    } finally {
      setRetrying(false);
    }
  };
  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
      aria-label="Diagnóstico del comprobante"
    >
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700">
        Diagnóstico auditable
      </p>
      {diagnosis ? (
        <>
          <h3 className="mt-2 text-base font-bold text-slate-900">
            {diagnosis.summary}
          </h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {diagnosis.action}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <span>
              Monto detectado: <strong>{observed("amountDetected")}</strong>
            </span>
            <span>
              Fecha detectada: <strong>{observed("dateDetected")}</strong>
            </span>
            <span>
              N.º transacción:{" "}
              <strong>{observed("transactionDetected")}</strong>
            </span>
            <span>
              Coincidencias de teléfono:{" "}
              <strong>{diagnosis.evidence.phoneMatchCount ?? "—"}</strong>
            </span>
            <span>
              Estrategia:{" "}
              <strong>
                {diagnosis.evidence.allocationStrategy || "Ninguna"}
              </strong>
            </span>
            <span>
              Sobrante:{" "}
              <strong>
                {diagnosis.evidence.leftoverAmount == null
                  ? "—"
                  : `$${Number(diagnosis.evidence.leftoverAmount).toFixed(2)}`}
              </strong>
            </span>
          </div>
          <p className="mt-3 text-xs text-slate-500">La lectura puede omitir datos visibles en la imagen.</p>
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-600">Diagnóstico no disponible para este comprobante.</p>
      )}
      {diagnosis && ["system", "extraction", "document_review"].includes(diagnosis.category) &&
        !row.voucher_id &&
        !row.dismissed_at && (
          <button
            type="button"
            onClick={() => setConfirmRetry(true)}
            disabled={retrying}
            className="mt-4 min-h-11 rounded-lg border border-rose-300 bg-rose-50 px-4 text-xs font-bold text-rose-800 disabled:opacity-50"
          >
            {retrying ? "Reintentando…" : "Reintentar procesamiento"}
          </button>
        )}
      {row.diagnostic_events?.length ||
      row.dismissed_at ||
      row.voucher_created_at ? (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="text-xs font-bold text-slate-700">Historial</p>
          <ol className="mt-2 space-y-2 text-xs text-slate-600">
            {(row.diagnostic_events || []).map((event, index) => (
              <li
                key={`${event.createdAt}-${index}`}
                className="flex justify-between gap-3"
              >
                <span>
                  {event.stage} · {event.reasonCode || event.outcome}
                  {event.evidence?.note ? ` · ${event.evidence.note}` : ""}
                </span>
                <time className="whitespace-nowrap">
                  {formatReceiptReceivedAt(event.createdAt)}
                </time>
              </li>
            ))}
            {row.dismissed_at && (
              <li>
                Descartado por {row.dismissed_by || "administración"} ·{" "}
                {formatReceiptReceivedAt(row.dismissed_at)}
              </li>
            )}
            {row.voucher_created_at && (
              <li>
                Voucher registrado (
                {row.voucher_source === "auto_applied"
                  ? "automático"
                  : "manual"}
                ) · {formatReceiptReceivedAt(row.voucher_created_at)}
              </li>
            )}
          </ol>
        </div>
      ) : null}
      {row.raw_ocr_text && (
        <details className="mt-4 rounded-xl border border-slate-200 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-slate-700">
            Comparar texto OCR con la imagen
          </summary>
          <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            {row.raw_ocr_text}
          </pre>
        </details>
      )}
      <div className="mt-5 border-t border-slate-100 pt-4">
        <p className="text-xs font-bold text-slate-800">Conclusión humana</p>
        <p className="mt-1 text-xs text-slate-500">Solo clasifica el caso; no modifica pagos.</p>
        {row.reviewed_at && (
          <p className="mt-2 text-xs text-emerald-700">
            Última revisión: {formatReceiptReceivedAt(row.reviewed_at)}
          </p>
        )}
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <SomaSelect label="Causa verificada" value={cause} onChange={setCause} options={[{ value: '', label: 'Selecciona la causa verificada' }, ...REVIEW_CHOICES.map(([value, label]) => ({ value, label }))]} />
          <button
            type="button"
            onClick={save}
            disabled={!cause || saving}
            className="min-h-11 rounded-lg bg-emerald-800 px-4 text-xs font-bold text-white disabled:opacity-50"
          >
            {saving ? "Guardando…" : "Guardar conclusión"}
          </button>
        </div>
        <textarea
          aria-label="Evidencia de la conclusión"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Qué se ve en la imagen y qué no pudo resolver SOMA…"
          className="mt-2 min-h-20 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-800"
        />
        {saveError && (
          <p role="alert" className="mt-2 text-xs text-rose-700">
            {saveError}
          </p>
        )}
      </div>
      {confirmRetry && (
        <div className="soma-sheet fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/65 p-4" role="dialog" aria-modal="true" aria-labelledby="retry-ocr-title" onKeyDown={(event) => { if (event.key === 'Escape') setConfirmRetry(false); }}>
          <div className="w-full max-w-md rounded-2xl border border-amber-100 bg-white p-6 shadow-2xl">
            <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><RefreshCw size={20} aria-hidden="true" /></div>
            <h3 id="retry-ocr-title" className="text-lg font-black text-slate-900">Reintentar lectura del comprobante</h3>
            <p className="mt-2 text-sm text-slate-600">El reintento puede registrar el pago automáticamente. Comprueba que sea el comprobante correcto.</p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button ref={retryCancelRef} type="button" onClick={() => setConfirmRetry(false)} className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50">Cancelar</button>
              <button type="button" onClick={() => void retryOcr()} className="min-h-11 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white hover:bg-amber-700">Reintentar procesamiento</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// Postgres entrega los timestamps históricos sin offset. En SOMA se guardan en UTC;
// añadirlo explícitamente evita que el navegador interprete "18:21" como hora local.
export function formatReceiptReceivedAt(value: string): string {
  const utcValue = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)
    ? value
    : `${value.replace(" ", "T")}Z`;
  const date = new Date(utcValue);
  if (Number.isNaN(date.getTime())) return "Fecha no disponible";
  return new Intl.DateTimeFormat("es-EC", {
    timeZone: "America/Guayaquil",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

const METRIC_TILES: {
  key: keyof WindowMetrics;
  label: string;
  accent: string;
}[] = [
  { key: "ingested", label: "Recibidos", accent: "text-slate-800" },
  { key: "autoApplied", label: "Auto-aplicados", accent: "text-emerald-600" },
  { key: "manual", label: "A mano", accent: "text-blue-600" },
  { key: "pending", label: "Pendientes", accent: "text-amber-600" },
  { key: "unidentified", label: "Sin identificar", accent: "text-rose-600" },
  { key: "duplicates", label: "Duplicados", accent: "text-slate-500" },
  { key: "notReceipts", label: "No eran comprobantes", accent: "text-slate-500" },
  { key: "unreadable", label: "Sin monto detectado", accent: "text-sky-700" },
  {
    key: "allocationReview",
    label: "Asignación a revisar",
    accent: "text-amber-700",
  },
  { key: "operational", label: "Límite operativo", accent: "text-violet-700" },
  {
    key: "systemFailures",
    label: "Fallo del sistema",
    accent: "text-rose-700",
  },
];

export default function ReceiptReviewPage() {
  // Antes esta pantalla no tenía menú: en el celular no había forma de salir de ella.
  const [collapsed, setCollapsed] = useState(false);
  const [rows, setRows] = useState<ReceiptReviewRow[]>([]);
  const [health, setHealth] = useState<HealthMetrics | null>(null);
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [causeFilter, setCauseFilter] = useState("all");
  const visibleRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          causeFilter === "all" ||
          (row.diagnosis?.category || "legacy") === causeFilter,
      ),
    [rows, causeFilter],
  );
  const causeCounts = useMemo(
    () =>
      rows.reduce<Record<string, number>>((counts, row) => {
        const key = row.diagnosis?.category || "legacy";
        counts[key] = (counts[key] || 0) + 1;
        return counts;
      }, {}),
    [rows],
  );

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, healthRes, calRes] = await Promise.all([
        fetch("/api/admin/receipt-review", { cache: "no-store" }),
        fetch("/api/admin/receipt-review/health", { cache: "no-store" }),
        fetch("/api/admin/receipt-review/calibration?days=90", {
          cache: "no-store",
        }),
      ]);
      if (!listRes.ok) throw new Error("request failed");
      const data = await listRes.json();
      setRows(Array.isArray(data) ? data : []);
      if (healthRes.ok) setHealth(await healthRes.json());
      if (calRes.ok) setCalibration(await calRes.json());
    } catch {
      setError("No se pudieron cargar los comprobantes.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const matchLabel = (row: ReceiptReviewRow) => {
    if (!row.phone_match_count) return "sin coincidencia";
    if (row.phone_match_count > 1)
      return `ambiguo (${row.phone_match_count} grupos)`;
    if (row.matched_full_name) return row.matched_full_name;
    if (row.matched_first_name)
      return [row.matched_last_name, row.matched_first_name].filter(Boolean).join(' - ');
    return "—";
  };

  const confidencePct = (row: ReceiptReviewRow) => {
    if (row.confidence_score === null || row.confidence_score === undefined)
      return "—";
    return `${Math.round(Number(row.confidence_score) * 100)}%`;
  };

  return (
    <div className="flex min-h-screen bg-[#f8fafc] font-sans">
    <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} mobileTitle="Revisar comprobantes" mobileSubtitle="Pagos recibidos por WhatsApp" />
    <main data-management-content className={`min-w-0 flex-1 pt-14 pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-all duration-300 lg:pt-0 lg:pb-0 ${collapsed ? "lg:ml-[80px]" : "lg:ml-[280px]"}`}>
    <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-6">
      <div className="mb-4 flex flex-col gap-4 sm:mb-6 sm:border-l-4 sm:border-emerald-700 sm:pl-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="hidden sm:block">
          <h1 className="text-2xl font-bold text-slate-800">
            Centro de evidencias · comprobantes
          </h1>
        </div>
        <button
          onClick={load}
          className="flex min-h-11 items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white sm:border-0 sm:bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition shrink-0"
        >
          <RefreshCw className="w-4 h-4" /> Actualizar
        </button>
      </div>

      {/* Celular: los indicadores se pliegan para que la lista de casos quede arriba. */}
      {(health || (calibration && calibration.resolved > 0)) && <div className="mb-4 sm:mb-0"><MobileDisclosure title="Indicadores de los últimos 7 días">
      {health && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          {METRIC_TILES.map((tile) => (
            <div
              key={tile.key}
              className="bg-white rounded-2xl shadow-sm border border-slate-100 px-4 py-3"
            >
              <div className="text-xs text-slate-500">{tile.label}</div>
              <div className={`text-2xl font-bold ${tile.accent}`}>
                {health.last7d[tile.key] ?? 0}
              </div>
              <div className="text-[11px] text-slate-400">
                24h: {health.last24h[tile.key] ?? 0}
              </div>
            </div>
          ))}
        </div>
      )}

      {calibration && calibration.resolved > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5 mb-6">
          <h2 className="text-sm font-semibold text-slate-700 mb-1">
            Calibración de la autonomía · últimos {calibration.windowDays} días
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl bg-slate-50 px-4 py-3">
              <div className="text-xs text-slate-500">Cobertura</div>
              <div className="text-3xl font-bold text-emerald-600">
                {calibration.coverage !== null
                  ? `${Math.round(calibration.coverage * 100)}%`
                  : "—"}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {calibration.autoApplied} de {calibration.resolved} pagos
                resueltos los aplicó la máquina sola.
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 px-4 py-3">
              <div className="text-xs text-slate-500">
                Exactitud de la propuesta
              </div>
              <div className="text-3xl font-bold text-blue-600">
                {calibration.proposalAccuracy.rate !== null
                  ? `${Math.round(calibration.proposalAccuracy.rate * 100)}%`
                  : "—"}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {calibration.proposalAccuracy.rate !== null
                  ? `En ${calibration.proposalAccuracy.matched} de ${calibration.proposalAccuracy.eligible} pagos manuales con propuesta limpia, la máquina había acertado exacto.`
                  : "Aún no hay pagos manuales con una propuesta limpia para comparar."}
              </div>
            </div>
          </div>
          {calibration.proposalAccuracy.rate !== null &&
            calibration.proposalAccuracy.rate >= 0.9 &&
            calibration.proposalAccuracy.eligible >= 10 && (
              <p className="text-xs text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2 mt-3">
                La máquina viene acertando muy seguido — hay margen para ampliar
                la autonomía con confianza.
              </p>
            )}
        </div>
      )}
      </MobileDisclosure></div>}

      {error && (
        <div className="mb-4 p-4 rounded-xl bg-red-50 text-red-700 text-sm">
          {error}
        </div>
      )}

      {!loading && rows.length > 0 && (
        <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-800">
              Causas observadas
            </h2>
            <p className="text-xs text-slate-500">
              {visibleRows.length} de {rows.length} casos
            </p>
          </div>
          <div
            className="flex gap-2 overflow-x-auto pb-1"
            aria-label="Filtrar por causa"
          >
            <button
              onClick={() => setCauseFilter("all")}
              aria-pressed={causeFilter === "all"}
              className={`min-h-11 shrink-0 rounded-full border px-3 py-2 text-xs font-semibold sm:min-h-0 ${causeFilter === "all" ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 text-slate-600"}`}
            >
              Todos · {rows.length}
            </button>
            {Object.entries(causeCounts).map(([key, count]) => (
              <button
                key={key}
                onClick={() => setCauseFilter(key)}
                aria-pressed={causeFilter === key}
                className={`min-h-11 shrink-0 rounded-full border px-3 py-2 text-xs font-semibold sm:min-h-0 ${causeFilter === key ? "border-slate-800 bg-slate-800 text-white" : causeOf({ diagnosis: { category: key } } as ReceiptReviewRow).tone}`}
              >
                {CAUSE_LABELS[key]?.label || key} · {count}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-20 text-slate-400">Cargando...</div>
      ) : rows.length === 0 ? (
        <div className="text-center py-20 text-slate-400">
          Todavía no llegó ningún comprobante por WhatsApp.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <div className="divide-y divide-slate-100 lg:hidden">
            {visibleRows.map((row) => {
              const outcome = outcomeOf(row);
              const cause = causeOf(row);
              return (
                <details key={row.intake_id} className="p-4">
                  <summary className="cursor-pointer list-none">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">
                          {matchLabel(row)}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatReceiptReceivedAt(row.received_at)} ·{" "}
                          {row.matched_group_name || "Sin grupo"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-lg px-2 py-1 text-xs font-semibold ${TONE_CLASSES[outcome.tone]}`}
                      >
                        {outcome.label}
                      </span>
                    </div>
                    <p className="mt-3 font-mono text-lg font-bold text-slate-900">
                      {row.parsed_amount !== null &&
                      row.parsed_amount !== undefined
                        ? `$${Number(row.parsed_amount).toFixed(2)}`
                        : "Monto no detectado"}
                    </p>
                    <span
                      className={`mt-2 inline-flex rounded-lg border px-2 py-1 text-xs font-semibold ${cause.tone}`}
                    >
                      {cause.label}
                    </span>
                    <p className="mt-2 text-xs text-indigo-700">
                      Toca para ver evidencia y siguiente paso
                    </p>
                  </summary>
                  <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm text-slate-600">
                    <DiagnosisDetail row={row} onSaved={load} />
                    <p>Teléfono: {row.phone}</p>
                    <p>Banco: {row.parsed_bank_name || "—"}</p>
                    <p>Confianza del OCR: {confidencePct(row)}</p>
                    <p>Transacción: {row.parsed_transaction_id || "—"}</p>
                    <p>Fecha detectada: {row.parsed_date || "—"}</p>
                    <p>Tipo: {row.receipt_type || "—"}</p>
                    <p className="break-words">Mensaje: {row.caption || "—"}</p>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/admin/receipt-review/${row.intake_id}/image`}
                      alt="Comprobante"
                      className="mt-3 max-h-96 w-full rounded-xl border border-slate-200 object-contain"
                    />
                  </div>
                </details>
              );
            })}
          </div>
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-4 py-3 text-left">Recibido</th>
                  <th className="px-4 py-3 text-left">Desenlace</th>
                  <th className="px-4 py-3 text-left">Causa</th>
                  <th className="px-4 py-3 text-left">Teléfono</th>
                  <th className="px-4 py-3 text-left">Miembro</th>
                  <th className="px-4 py-3 text-left">Grupo</th>
                  <th className="px-4 py-3 text-right">Monto</th>
                  <th className="px-4 py-3 text-left">Banco</th>
                  <th className="px-4 py-3 text-right">Confianza</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((row) => {
                  const outcome = outcomeOf(row);
                  const cause = causeOf(row);
                  const rowTint =
                    outcome.tone === "rose"
                      ? "bg-rose-50/40"
                      : outcome.tone === "amber"
                        ? "bg-amber-50/40"
                        : "";
                  return (
                    <React.Fragment key={row.intake_id}>
                      <tr className={`hover:bg-slate-50 ${rowTint}`}>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                          {formatReceiptReceivedAt(row.received_at)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-1 rounded-lg text-xs font-medium ${TONE_CLASSES[outcome.tone]}`}
                          >
                            {outcome.label}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded-lg border px-2 py-1 text-xs font-semibold ${cause.tone}`}
                          >
                            {cause.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                          {row.phone}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-800 capitalize">
                          {matchLabel(row)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {row.matched_group_name || "—"}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-800 whitespace-nowrap">
                          {row.parsed_amount !== null &&
                          row.parsed_amount !== undefined
                            ? `$${Number(row.parsed_amount).toFixed(2)}`
                            : "—"}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {row.parsed_bank_name || "—"}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-800">
                          {confidencePct(row)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() =>
                              setExpandedId(
                                expandedId === row.intake_id
                                  ? null
                                  : row.intake_id,
                              )
                            }
                            className="text-indigo-600 hover:underline text-xs font-medium"
                          >
                            {expandedId === row.intake_id ? "Ocultar" : "Ver"}
                          </button>
                        </td>
                      </tr>
                      {expandedId === row.intake_id && (
                        <tr>
                          <td colSpan={10} className="px-4 py-4 bg-slate-50">
                            <div className="flex flex-col sm:flex-row gap-6">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`/api/admin/receipt-review/${row.intake_id}/image`}
                                alt="Comprobante"
                                className="max-w-xs w-full sm:w-64 rounded-lg border border-slate-200 object-contain"
                              />
                              <div className="text-xs text-slate-600 space-y-1">
                                <DiagnosisDetail row={row} onSaved={load} />
                                <p>
                                  <span className="font-semibold">
                                    N° comprobante:
                                  </span>{" "}
                                  {row.parsed_transaction_id || "—"}
                                </p>
                                <p>
                                  <span className="font-semibold">
                                    Fecha parseada:
                                  </span>{" "}
                                  {row.parsed_date || "—"}
                                </p>
                                <p>
                                  <span className="font-semibold">Tipo:</span>{" "}
                                  {row.receipt_type || "—"}
                                </p>
                                <p>
                                  <span className="font-semibold">
                                    Estrategia:
                                  </span>{" "}
                                  {row.allocation_strategy || "ninguna"}
                                </p>
                                <p>
                                  <span className="font-semibold">
                                    Caption del mensaje:
                                  </span>{" "}
                                  {row.caption || "—"}
                                </p>
                                <p>
                                  <span className="font-semibold">
                                    Sobrante:
                                  </span>{" "}
                                  {row.leftover_amount !== null &&
                                  row.leftover_amount !== undefined
                                    ? `$${Number(row.leftover_amount).toFixed(2)}`
                                    : "—"}
                                </p>
                                <div>
                                  <span className="font-semibold">
                                    Asignación propuesta:
                                  </span>
                                  {row.proposed_allocations &&
                                  row.proposed_allocations.length > 0 ? (
                                    <ul className="list-disc list-inside mt-1">
                                      {row.proposed_allocations.map((a) => (
                                        <li key={a.chargeId}>
                                          Cargo {a.chargeId.slice(0, 8)}… — $
                                          {a.amount.toFixed(2)} (multa $
                                          {a.fine.toFixed(2)})
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <span> ninguna</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
    </main>
    </div>
  );
}
