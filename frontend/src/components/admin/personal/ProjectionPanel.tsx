"use client";

import { useEffect, useState } from "react";
import { Info, TrendingUp } from "lucide-react";
import { fmt, formatDate, formatRatePct } from "./format";
import { api, personalApi } from "./usePersonal";
import { Badge, Eyebrow, Field, inputClass, Panel, Segmented, SparkBars, Stat } from "./ui";
import type { Projection } from "./types";

/** `oct 26`: corto, para la lista de meses. */
const shortMonth = (month: string) =>
  new Date(`${month}-01T12:00:00`).toLocaleDateString("es-EC", { month: "short", year: "2-digit" }).replace(/\./g, "");

/**
 * Modelo predictivo: cuánto interés generará el saldo ACTUAL en los próximos meses. La simulación
 * corre en el servidor con la misma regla que el cálculo real (capitalización diaria, el viernes
 * cubre 3 días, los feriados alargan el pago), no en una copia en el navegador que pudiera divergir.
 */
export function ProjectionPanel({ userId, refreshKey }: { userId: string; refreshKey: string }) {
  const [horizon, setHorizon] = useState<"6" | "12" | "24">("12");
  const [deposit, setDeposit] = useState("");
  const [data, setData] = useState<Projection | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    // Espera a que termine de escribir el aporte antes de consultar.
    const timer = setTimeout(async () => {
      try {
        const amount = Number(deposit.replace(",", "."));
        const query = `months=${horizon}${Number.isFinite(amount) && amount > 0 ? `&monthlyDeposit=${amount}` : ""}`;
        const result = await api<Projection>(`${personalApi(userId)}/interest/projection?${query}`);
        if (!Array.isArray(result?.months)) throw new Error("La proyección devolvió una respuesta inválida.");
        if (!cancelled) { setData(result); setError(""); }
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "No se pudo calcular la proyección.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [userId, horizon, deposit, refreshKey]);

  const full = data?.months.filter((m) => !m.partial) ?? [];
  const typicalMonth = full[0] ?? data?.months[0];

  return (
    <Panel
      title="Proyección de interés"
      description="Cuánto generará tu saldo actual, con la misma regla que aplica el banco."
      action={<Segmented label="Horizonte de la proyección" value={horizon} onChange={setHorizon} options={[{ value: "6", label: "6 meses" }, { value: "12", label: "12 meses" }, { value: "24", label: "24 meses" }]} />}
    >
      {error ? (
        <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>
      ) : !data ? (
        <div className="space-y-4 animate-pulse" aria-label="Calculando la proyección">
          <div className="grid grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-2xl bg-slate-100" />)}</div>
          <div className="h-20 rounded-2xl bg-slate-100" />
        </div>
      ) : (
        <div className={`space-y-6 transition-opacity ${loading ? "opacity-60" : ""}`}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Stat tone="teal" icon={<TrendingUp className="h-4 w-4" />} label="Un mes típico"
              value={typicalMonth ? `+${fmt(typicalMonth.interest)}` : "—"} valueClass="text-teal-700"
              hint={typicalMonth ? `${typicalMonth.businessDays} días hábiles` : undefined} />
            <Stat label={`Total en ${horizon} meses`} value={`+${fmt(data.totalInterest)}`} hint={`≈ ${fmt(data.totalInterest / Number(horizon))} por mes`} />
            <Stat label="Saldo estimado al final" value={fmt(data.endBalance)} hint={`Hoy: ${fmt(data.baseBalance)}`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <Eyebrow>Interés por mes</Eyebrow>
              <div className="mt-3">
                <SparkBars values={data.months.map((m) => m.interest)} labels={data.months.map((m) => `${shortMonth(m.month)}: ${fmt(m.interest)}`)} height={96} ariaLabel="Interés proyectado por mes" />
              </div>
              <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                {data.months.map((m) => (
                  <li key={m.month} className="flex items-baseline justify-between gap-2 border-b border-slate-100 py-1.5">
                    <span className="capitalize text-slate-500">{shortMonth(m.month)}{m.partial && <span className="ml-1 text-[10px] text-slate-400">(resto)</span>}</span>
                    <span className="font-semibold tabular-nums text-slate-900">{fmt(m.interest)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-4 lg:col-span-2">
              <Field label="¿Y si agregas dinero cada mes? (opcional)" hint="Se suma el primer día de cada mes siguiente y también genera interés.">
                <input inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0,00" aria-label="Aporte mensual" className={inputClass} />
              </Field>
              <div className="rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-500">
                <p className="mb-1.5 font-semibold text-slate-700">Supuestos de la estimación</p>
                <ul className="space-y-1">
                  <li>• Saldo de hoy: <strong className="text-slate-700">{fmt(data.baseBalance)}</strong>{data.groupCapital > 0 && <> ({fmt(data.personalBalance)} personal + {fmt(data.groupCapital)} de grupos)</>}.</li>
                  <li>• Tasa: {formatRatePct(data.effectiveRate)} efectiva = {formatRatePct(data.annualRate)} nominal sobre {data.dayBasis} días.</li>
                  <li>• Desde el {formatDate(data.fromDate)}. El saldo solo cambia por el interés{data.monthlyDeposit > 0 && ` y por ${fmt(data.monthlyDeposit)} al mes`}.</li>
                  <li>• La tasa no cambia y los gastos o ingresos futuros no se consideran.</li>
                </ul>
              </div>
              {data.approximate && (
                <p className="flex items-start gap-2 text-xs text-amber-800">
                  <Badge tone="amber"><Info className="h-3 w-3" /> Aproximado</Badge>
                  <span>Los feriados posteriores al {formatDate(data.holidaysKnownUntil)} no están cargados, así que la cifra puede variar unos centavos.</span>
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}
