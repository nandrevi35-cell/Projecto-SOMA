"use client";

import { FormEvent, useEffect, useState } from "react";
import { CalendarClock, Check, ChevronDown, Info, Pencil, Plus, RefreshCw, Settings2, Sprout, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { daysLabel, ecuadorToday, fmt, formatDate, formatDayShort, formatRatePct, monthLabel, nominalFromEffective } from "./format";
import { accrualMonths } from "./statement";
import { api, personalApi } from "./usePersonal";
import { ProjectionPanel } from "./ProjectionPanel";
import { Badge, btnGhost, btnPrimary, btnSecondary, btnTiny, Empty, Eyebrow, Field, inputClass, Panel, Segmented, SparkBars, Stat, Switch } from "./ui";
import type { Dashboard, InterestAccrual, InterestOverview } from "./types";

const tomorrow = () => {
  const [y, m, d] = ecuadorToday().split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

// ------------------------------------------------------------------ activación y ajustes
function SettingsCard({ userId, interest, onChanged }: { userId: string; interest: InterestOverview; onChanged: () => Promise<void> | void }) {
  const s = interest.settings;
  const [pct, setPct] = useState(String(+(s.effectiveRate * 100).toFixed(4)));
  const [basis, setBasis] = useState<"360" | "365">(String(s.dayBasis) as "360" | "365");
  const [includeCapital, setIncludeCapital] = useState(s.includeGroupCapital);
  const [label, setLabel] = useState(s.accountLabel);
  const [startOn, setStartOn] = useState(s.startOn ?? tomorrow());
  const [open, setOpen] = useState(!s.enabled);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPct(String(+(s.effectiveRate * 100).toFixed(4)));
    setBasis(String(s.dayBasis) as "360" | "365");
    setIncludeCapital(s.includeGroupCapital);
    setLabel(s.accountLabel);
    if (s.startOn) setStartOn(s.startOn);
  }, [s.effectiveRate, s.dayBasis, s.includeGroupCapital, s.accountLabel, s.startOn]);

  const put = async (patch: Record<string, unknown>, okMessage: string) => {
    setSaving(true);
    try {
      await api(`${personalApi(userId)}/interest`, "PUT", patch);
      toast.success(okMessage);
      await onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  const rate = Number(pct) / 100;
  const rateValid = Number.isFinite(rate) && rate >= 0.0001 && rate <= 0.5;
  const nominal = rateValid ? nominalFromEffective(rate) : null;
  const settingsPatch = () => ({ effectiveRate: Math.round(rate * 1e6) / 1e6, dayBasis: Number(basis), includeGroupCapital: includeCapital, accountLabel: label.trim() || undefined });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!rateValid) { toast.error("La tasa debe estar entre 0,01 % y 50 %."); return; }
    void put(s.enabled ? settingsPatch() : { ...settingsPatch(), enabled: true, startOn }, s.enabled ? "Ajustes guardados." : "Interés diario activado.");
  };

  return (
    <Panel flush>
      <div className="flex flex-wrap items-center gap-4 px-5 py-5 sm:px-6">
        <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${s.enabled ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-400"}`}><Sprout className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">{s.accountLabel}</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {s.enabled
              ? `Activo desde el ${formatDate(s.startOn)} · ${formatRatePct(s.effectiveRate)} efectiva (${formatRatePct(s.annualRate)} nominal) sobre ${s.dayBasis} días`
              : "Desactivado. Actívalo para que SOMA registre el interés cada día hábil."}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {s.enabled && <Badge tone="teal">Activo</Badge>}
          <Switch label="Interés diario" checked={s.enabled} disabled={saving}
            onChange={(next) => (next ? setOpen(true) : void put({ enabled: false }, "Interés diario desactivado. El historial se conserva."))} />
        </div>
      </div>

      <div className="border-t border-slate-100">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-sm font-semibold text-slate-600 hover:bg-slate-50 sm:px-6">
          <span className="inline-flex items-center gap-2"><Settings2 className="h-4 w-4" /> {s.enabled ? "Ajustes del cálculo" : "Configurar y activar"}</span>
          <span className="text-xs font-normal text-slate-400">{open ? "Ocultar" : "Mostrar"}</span>
        </button>
        {open && (
          <form onSubmit={onSubmit} className="space-y-5 border-t border-slate-100 px-5 py-5 sm:px-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tasa efectiva anual del tarifario (%)"
                hint={nominal !== null
                  ? <>SOMA la convierte a la <strong>nominal que aplica el banco</strong>: <strong className="text-teal-700">{formatRatePct(nominal)}</strong> sobre {basis} días. Ej.: Banco Pichincha, Ahorro Flexible (oct. 2026) 4,75 % efectiva → 4,6496 % nominal, base 360.</>
                  : "Ingresa un valor entre 0,01 % y 50 %."}>
                <input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value.replace(",", "."))} className={inputClass} aria-label="Tasa efectiva anual" />
              </Field>
              <Field label="Base de días del año" hint="360 es la convención bancaria habitual.">
                <div className="pt-1"><Segmented label="Base de días" value={basis} onChange={setBasis} options={[{ value: "360", label: "360 días" }, { value: "365", label: "365 días" }]} /></div>
              </Field>
              <Field label="Nombre de la cuenta">
                <input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} className={inputClass} />
              </Field>
              {!s.enabled && (
                <Field label="Empezar el" hint="Por defecto, mañana. El día anterior no se puede reconstruir con exactitud.">
                  <input type="date" value={startOn} min={ecuadorToday()} onChange={(e) => setStartOn(e.target.value)} className={inputClass} />
                </Field>
              )}
            </div>
            <div className="flex items-start gap-4 rounded-2xl bg-slate-50 p-4">
              <Switch label="Incluir el capital de los grupos" checked={includeCapital} onChange={setIncludeCapital} />
              <div>
                <p className="text-sm font-semibold text-slate-800">Incluir el capital de los grupos vinculados</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  El banco calcula sobre <strong>todo</strong> el saldo de la cuenta. Si el dinero de tus grupos entra a esta misma cuenta, déjalo activado para que la base coincida con la del banco.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="submit" disabled={saving || !rateValid} className={btnPrimary}>
                {saving ? "Guardando…" : s.enabled ? "Guardar ajustes" : "Activar interés diario"}
              </button>
            </div>
          </form>
        )}
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------------ historial
function AccrualRow({ accrual, userId, onChanged }: { accrual: InterestAccrual; userId: string; onChanged: () => Promise<void> | void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const diff = accrual.bankAmount === null ? null : Math.round((accrual.bankAmount - accrual.computedAmount) * 100) / 100;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const amount = Math.round(Number(value.replace(",", ".")) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) { toast.error("Ingresa el monto que acreditó el banco."); return; }
    setSaving(true);
    try {
      await api(`${personalApi(userId)}/interest/accruals/${accrual.id}/reconcile`, "POST", { bankAmount: amount });
      toast.success("Interés conciliado con el banco.");
      setEditing(false);
      await onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo conciliar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="px-5 py-3.5 sm:px-6">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold capitalize text-slate-900">{formatDayShort(accrual.accrualOn)}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {daysLabel(accrual.days)} · base {fmt(accrual.baseBalance)}
            {accrual.groupCapital > 0 && <span className="text-slate-400"> ({fmt(accrual.personalBalance)} + {fmt(accrual.groupCapital)} de grupos)</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {accrual.estimated && <Badge tone="amber" className="hidden sm:inline-flex">Estimado</Badge>}
          {diff !== null && (
            <Badge tone={diff === 0 ? "emerald" : "sky"}>{diff === 0 ? "Coincide con el banco" : `Banco ${diff > 0 ? "+" : "−"}${fmt(Math.abs(diff))}`}</Badge>
          )}
        </div>
        <div className="w-20 text-right">
          <p className="text-sm font-semibold tabular-nums text-teal-700">+{fmt(accrual.recordedAmount || accrual.computedAmount)}</p>
        </div>
        <button type="button" aria-label={`Conciliar el interés del ${formatDayShort(accrual.accrualOn)}`} onClick={() => { setEditing((v) => !v); setValue(accrual.bankAmount === null ? "" : String(accrual.bankAmount)); }} className={`${btnTiny} text-slate-500 hover:bg-slate-100`}>
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </div>
      {editing && (
        <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3 rounded-2xl bg-slate-50 p-3">
          <div className="min-w-40 flex-1">
            <Field label={`Interés que acreditó el banco (calculado: ${fmt(accrual.computedAmount)})`}>
              <input inputMode="decimal" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="0,00" className={inputClass} />
            </Field>
          </div>
          <button type="submit" disabled={saving} className={btnPrimary}><Check className="h-4 w-4" /> Guardar</button>
          <button type="button" onClick={() => setEditing(false)} className={btnGhost}>Cancelar</button>
        </form>
      )}
    </li>
  );
}

// ------------------------------------------------------------------------- feriados
function Holidays({ interest, onChanged, canEdit }: { interest: InterestOverview; onChanged: () => Promise<void> | void; canEdit: boolean }) {
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!date || !name.trim()) { toast.error("Indica la fecha y el nombre del feriado."); return; }
    setSaving(true);
    try {
      await api("/api/admin/personal/interest/holidays", "POST", { date, name: name.trim() });
      setDate(""); setName("");
      toast.success("Feriado agregado.");
      await onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo agregar.");
    } finally { setSaving(false); }
  };
  const remove = async (day: string) => {
    try {
      await api(`/api/admin/personal/interest/holidays/${day}`, "DELETE");
      toast.success("Feriado eliminado.");
      await onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo eliminar.");
    }
  };

  return (
    <Panel title="Feriados bancarios" description="Un feriado entre semana alarga el pago del día anterior hasta el siguiente día hábil.">
      {interest.upcomingHolidays.length ? (
        <ul className="divide-y divide-slate-100">
          {interest.upcomingHolidays.map((h) => (
            <li key={h.date} className="flex items-center gap-3 py-2.5 text-sm">
              <CalendarClock className="h-4 w-4 text-slate-400" />
              <span className="w-28 font-medium capitalize text-slate-800">{formatDayShort(h.date)}</span>
              <span className="flex-1 truncate text-slate-500">{h.name}</span>
              {canEdit && <button type="button" aria-label={`Eliminar el feriado ${h.name}`} onClick={() => remove(h.date)} className={`${btnTiny} text-slate-400 hover:bg-rose-50 hover:text-rose-600`}><Trash2 className="h-3.5 w-3.5" /></button>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">{canEdit ? "No hay feriados cargados a futuro. Agrégalos para que los pagos de esos días cubran los días correctos." : "No hay feriados cargados a futuro."}</p>
      )}
      {canEdit ? <>
      <form onSubmit={add} className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
        <div className="w-40"><Field label="Fecha"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} /></Field></div>
        <div className="min-w-48 flex-1"><Field label="Nombre"><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Día de Difuntos" className={inputClass} /></Field></div>
        <button type="submit" disabled={saving} className={btnSecondary}><Plus className="h-4 w-4" /> Agregar</button>
      </form>
      <p className="mt-3 flex items-start gap-2 text-xs text-slate-500">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Los feriados que se trasladan por decreto (varios de 2027) no están cargados todavía: agrégalos cuando se publiquen.
      </p>
      </> : (
        <p className="mt-3 flex items-start gap-2 text-xs text-slate-500">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Los feriados son los mismos para todos y los carga el administrador.
        </p>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------- panel
export function InterestPanel({ userId, data, onChanged, canEditHolidays = true }: { userId: string; data: Dashboard; onChanged: () => Promise<void> | void; canEditHolidays?: boolean }) {
  const interest = data.interest;
  const [running, setRunning] = useState(false);

  if (!interest) {
    return (
      <Panel>
        <Empty icon={<Sprout className="h-6 w-6" />} title="El interés no está disponible" text="No se pudo cargar esta sección. Recarga la página; si continúa, avisa al administrador del sistema." />
      </Panel>
    );
  }
  const { settings, summary } = interest;
  const run = async () => {
    setRunning(true);
    try {
      const result = await api<{ created: number }>(`${personalApi(userId)}/interest/run`, "POST");
      toast.success(result.created ? `Se registraron ${result.created} día(s) pendientes.` : "No había días pendientes por registrar.");
      await onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo ejecutar.");
    } finally { setRunning(false); }
  };
  const bars = [...interest.accruals].reverse();
  const projection = <ProjectionPanel userId={userId} refreshKey={`${settings.enabled}-${settings.effectiveRate}-${settings.dayBasis}-${settings.includeGroupCapital}-${settings.startOn}`} />;

  return (
    <div className="space-y-6">
      {!settings.enabled && <SettingsCard userId={userId} interest={interest} onChanged={onChanged} />}
      {!settings.enabled && projection}

      {settings.enabled && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat tone="teal" icon={<Sprout className="h-4 w-4" />} label={summary.next ? "Próximo interés" : "Interés"}
              value={summary.next ? `+${fmt(summary.next.estimatedAmount)}` : "—"} valueClass="text-teal-700"
              hint={summary.next ? `${formatDayShort(summary.next.accrualOn)} · ${daysLabel(summary.next.days)}` : undefined} />
            <Stat label="Este mes" value={fmt(summary.monthTotal)} />
            <Stat label="Este año" value={fmt(summary.yearTotal)} />
            <Stat label="Acumulado" value={fmt(summary.lifetimeTotal)} hint={`${summary.accrualCount} ${summary.accrualCount === 1 ? "devengo" : "devengos"}`} />
          </div>

          {projection}

          {summary.next && (
            <details className="group rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 text-sm font-semibold text-slate-900 sm:px-6 [&::-webkit-details-marker]:hidden">
                ¿Cómo se calcula el interés?
                <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
              </summary>
              <div className="grid gap-6 border-t border-slate-100 p-5 sm:p-6 md:grid-cols-2">
                <div>
                  <Eyebrow>Cómo se calculará el próximo</Eyebrow>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    <span className="font-semibold tabular-nums text-slate-900">{fmt(summary.next.baseBalance)}</span> de saldo
                    {" × "}<span className="font-semibold text-slate-900">{formatRatePct(settings.annualRate)}</span> <span className="text-slate-400">({formatRatePct(settings.effectiveRate)} efectiva)</span>
                    {" ÷ "}<span className="font-semibold text-slate-900">{settings.dayBasis}</span>
                    {" × "}<span className="font-semibold text-slate-900">{daysLabel(summary.next.days)}</span>
                    {" = "}<span className="font-semibold tabular-nums text-teal-700">{fmt(summary.next.estimatedAmount)}</span>
                  </p>
                  <ul className="mt-4 space-y-2 text-xs leading-relaxed text-slate-500">
                    <li>• El saldo es el de <strong>cierre del día</strong> e incluye el interés ya acreditado: el interés se capitaliza.</li>
                    <li>• Lunes a jueves cubren 1 día; el viernes cubre 3 (viernes, sábado y domingo); un feriado alarga el pago.</li>
                    <li>• Se redondea al centavo, de la mitad hacia arriba, como hace el banco.</li>
                    <li>• El banco lo entrega a las <strong>00:30 del día siguiente</strong> (el del lunes, el martes; el del viernes, el sábado) y SOMA lo registra a esa hora, con la fecha del día que cubre.</li>
                  </ul>
                </div>
                <div>
                  <Eyebrow>Últimos días</Eyebrow>
                  <div className="mt-3">
                    {bars.length > 1
                      ? <SparkBars values={bars.map((a) => a.recordedAmount || a.computedAmount)} labels={bars.map((a) => `${formatDayShort(a.accrualOn)}: ${fmt(a.recordedAmount || a.computedAmount)}`)} height={88} ariaLabel="Interés devengado por día" />
                      : <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-400">El gráfico aparece cuando haya más de un día registrado.</p>}
                  </div>
                </div>
              </div>
            </details>
          )}

          <Panel title="Historial de interés" description="Cada devengo guarda el saldo, la tasa y los días con que se calculó. Si el banco acreditó otro monto, concíliarlo ajusta el movimiento." flush
            action={<button type="button" onClick={run} disabled={running} className={btnGhost} title="Registra los días vencidos que hubieran quedado pendientes"><RefreshCw className={`h-4 w-4 ${running ? "animate-spin" : ""}`} /> Revisar pendientes</button>}>
            {interest.accruals.length ? (
              accrualMonths(interest.accruals).map((group, index) => (
                <details key={group.month} open={index === 0} className="group border-b border-slate-100 last:border-b-0">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 bg-slate-50/80 px-5 text-sm sm:px-6 [&::-webkit-details-marker]:hidden">
                    <span className="font-semibold text-slate-700">{monthLabel(group.month)} <span className="font-normal text-slate-500">· {group.items.length} {group.items.length === 1 ? "pago" : "pagos"}</span></span>
                    <span className="flex items-center gap-2"><strong className="tabular-nums text-teal-700">+{fmt(group.total)}</strong><ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" /></span>
                  </summary>
                  <ul className="divide-y divide-slate-100">
                    {group.items.map((a) => <AccrualRow key={a.id} accrual={a} userId={userId} onChanged={onChanged} />)}
                  </ul>
                </details>
              ))
            ) : (
              <Empty icon={<Sprout className="h-6 w-6" />} title="Todavía no hay interés registrado"
                text={summary.next ? `El primero se registrará el ${formatDate(summary.next.postsAt.slice(0, 10))} a las 00:30 (interés del ${formatDate(summary.next.accrualOn)}).` : "Aparecerá aquí cuando empiece el primer día hábil."} />
            )}
          </Panel>
        </>
      )}

      {settings.enabled && <SettingsCard userId={userId} interest={interest} onChanged={onChanged} />}

      <Holidays interest={interest} onChanged={onChanged} canEdit={canEditHolidays} />
    </div>
  );
}
