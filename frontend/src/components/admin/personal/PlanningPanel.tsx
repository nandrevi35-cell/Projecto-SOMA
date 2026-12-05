"use client";

import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowDownLeft, BellRing, ArrowUpRight, CalendarRange, Check, CheckCircle2, Clock, Pencil, Repeat, Sprout, Trash2, X } from "lucide-react";
import { ecuadorToday, fmtBalance, FREQUENCY_LABEL, formatDate, formatDayShort, formatRatePct, monthLabel } from "./format";
import { PlanningChart } from "./PlanningChart";
import { api, personalApi } from "./usePersonal";
import { Badge, btnPrimary, btnSecondary, btnTiny, Empty, Eyebrow, Panel, Segmented, Switch } from "./ui";
import type { Dashboard, Obligation, PageActions, Plan, PlanningEvent, PlanningProjection } from "./types";

type Horizon = "auto" | "3" | "6" | "12" | "year";

const HORIZONS: { value: Horizon; label: string }[] = [
  { value: "auto", label: "Hasta lo último planificado" },
  { value: "3", label: "3 meses" },
  { value: "6", label: "6 meses" },
  { value: "12", label: "1 año" },
  { value: "year", label: "Hasta fin de año" },
];

/** Último día del mes que está `months` meses después del actual. */
function endOfMonthAhead(today: string, months: number) {
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m + months, 0)).toISOString().slice(0, 10);
}

function untilFor(horizon: Horizon, today: string): string | undefined {
  if (horizon === "auto") return undefined;
  if (horizon === "year") return `${today.slice(0, 4)}-12-31`;
  return endOfMonthAhead(today, Number(horizon));
}

// ------------------------------------------------------------------------ ecuación del dinero
function Term({ op, label, value, tone, hint, strong = false }: { op?: string; label: string; value: number; tone?: "rose" | "emerald" | "teal"; hint?: ReactNode; strong?: boolean }) {
  const color = strong ? (value < 0 ? "text-rose-700" : "text-slate-900") : tone === "rose" ? "text-rose-700" : tone === "emerald" ? "text-emerald-700" : tone === "teal" ? "text-teal-700" : "text-slate-900";
  return (
    <div className={`flex min-w-0 items-start gap-3 ${strong ? "rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-900/[0.06] sm:p-4" : "p-3 sm:p-4"}`}>
      {op && <span aria-hidden className="mt-6 w-4 shrink-0 text-center text-lg font-semibold text-slate-300">{op}</span>}
      <div className="min-w-0">
        <Eyebrow>{label}</Eyebrow>
        <p className={`mt-1.5 truncate tabular-nums tracking-tight ${strong ? "text-2xl font-semibold sm:text-3xl" : "text-xl font-semibold"} ${color}`}>{fmtBalance(value)}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
    </div>
  );
}

function MoneyEquation({ projection, count }: { projection: PlanningProjection; count: { expense: number; income: number } }) {
  const p = projection;
  return (
    <div className="rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
      <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">Tu dinero planificado</h2>
        <p className="mt-0.5 text-sm text-slate-500">Solo tu dinero personal. El capital de los grupos no se reserva ni se gasta aquí.</p>
      </div>
      <div className="space-y-1 p-2 sm:p-3">
        <p className="px-3 pt-2 text-xs font-semibold text-slate-400 sm:px-4">Hoy, si apartas todo lo que vas a gastar</p>
        <div className="grid gap-1 sm:grid-cols-3">
          <Term label="Saldo real" value={p.personalBalance} hint="Lo que tienes hoy" />
          <Term op="−" label="Gastos planificados" value={p.plannedExpense} tone="rose" hint={`${count.expense} ${count.expense === 1 ? "gasto" : "gastos"} reservados`} />
          <Term op="=" label="Dinero disponible" value={p.available} strong hint={p.available < 0 ? `Te faltan ${fmtBalance(-p.available)} sin contar ingresos` : "Libre para usar sin tocar lo reservado"} />
        </div>
        <p className="px-3 pt-3 text-xs font-semibold text-slate-400 sm:px-4">Al {formatDate(p.until)}, si llega lo que esperas</p>
        <div className={`grid gap-1 ${p.interest.included ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
          <Term label="Dinero disponible" value={p.available} />
          <Term op="+" label="Ingresos planificados" value={p.plannedIncome} tone="emerald" hint={`${count.income} ${count.income === 1 ? "ingreso" : "ingresos"} esperados`} />
          {p.interest.included && <Term op="+" label="Interés proyectado" value={p.interest.total} tone="teal" hint={p.interest.effectiveRate ? `${formatRatePct(p.interest.effectiveRate)} efectiva, día a día` : undefined} />}
          <Term op="=" label="Saldo proyectado" value={p.endBalance} strong hint={`Al ${formatDayShort(p.until)}`} />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------ diagnóstico
function Diagnosis({ projection }: { projection: PlanningProjection }) {
  const short = projection.firstShortfall;
  if (short) {
    const missing = -projection.lowest.balance;
    return (
      <div role="status" className="flex gap-3 rounded-2xl bg-rose-50 p-4 ring-1 ring-rose-600/15 sm:p-5">
        <AlertTriangle aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
        <div className="text-sm">
          <p className="font-semibold text-rose-900">No alcanza: el {formatDayShort(short.date)} tu saldo quedaría en {fmtBalance(short.balance)}.</p>
          <p className="mt-1 text-rose-800">
            Para cubrir todo a tiempo necesitas conseguir <strong className="tabular-nums">{fmtBalance(missing)}</strong> antes del {formatDate(short.date)}
            {projection.lowest.date !== short.date && <> (el punto más bajo es el {formatDayShort(projection.lowest.date)})</>}
            , o mover algún gasto a una fecha posterior a un ingreso.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div role="status" className="flex gap-3 rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-600/15 sm:p-5">
      <CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
      <div className="text-sm">
        <p className="font-semibold text-emerald-900">Todo lo planificado está cubierto.</p>
        <p className="mt-1 text-emerald-800">
          Lo más bajo que llegará tu saldo es <strong className="tabular-nums">{fmtBalance(projection.lowest.balance)}</strong> el {formatDayShort(projection.lowest.date)}.
        </p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------- línea de tiempo
/**
 * Una fila por evento de la proyección. Planificación propia: Cumplido / Editar / Cancelar. Pago por
 * realizar: el vencimiento actual se confirma, pospone o elimina como siempre; las repeticiones
 * siguientes son solo previsión (sin acciones), para que el arriendo de cada mes cuente en el saldo.
 */
function EventRow({ event, plan, payment, actions }: { event: PlanningEvent; plan?: Plan; payment?: Obligation; actions: PageActions }) {
  const income = event.kind === "income";
  const d = new Date(`${event.plannedOn}T12:00:00`);
  const forecast = event.source === "payment" && !event.actionable;
  const notes = plan?.notes;
  const category = plan?.category_name ?? payment?.category_name;
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6 ${forecast ? "bg-slate-50/40" : ""}`}>
      <div className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl ${event.overdue ? "bg-amber-50 text-amber-800" : forecast ? "border border-dashed border-slate-300 bg-white text-slate-400" : "bg-slate-100 text-slate-700"}`}>
        <span className="text-base font-semibold leading-none tabular-nums">{d.getDate()}</span>
        <span className="mt-0.5 text-[10px] font-semibold uppercase">{d.toLocaleDateString("es-EC", { month: "short" }).replace(/\./g, "")}</span>
      </div>
      <div className="min-w-0 flex-1 basis-44">
        <p className={`truncate font-semibold ${forecast ? "text-slate-500" : "text-slate-900"}`}>{event.description}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          {event.source === "payment" ? (
            <Badge tone="amber"><Repeat className="h-3 w-3" />{event.frequency === "one_time" ? "Pago" : `Pago · ${(FREQUENCY_LABEL[event.frequency ?? ""] ?? "").toLowerCase()}`}</Badge>
          ) : (
            <Badge tone={income ? "emerald" : "rose"}>{income ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}{income ? "Ingreso" : "Gasto"}</Badge>
          )}
          {forecast && <span>Próximo vencimiento</span>}
          {category && <span>{category}</span>}
          {event.overdue && <Badge tone="amber">Fecha pasada · se cuenta hoy</Badge>}
          {event.interestBefore > 0 && <span className="inline-flex items-center gap-1 text-teal-700"><Sprout className="h-3 w-3" />+{fmtBalance(event.interestBefore)} de interés antes</span>}
        </p>
        {notes && <p className="mt-1 truncate text-xs text-slate-400">{notes}</p>}
      </div>
      <div className="text-right">
        <p className={`text-lg font-semibold tabular-nums ${forecast ? "text-slate-500" : income ? "text-emerald-700" : "text-slate-900"}`}>{income ? "+" : "−"}{fmtBalance(event.amount)}</p>
        <p className={`text-xs tabular-nums ${event.balanceAfter < 0 ? "font-semibold text-rose-700" : "text-slate-500"}`}>Queda {fmtBalance(event.balanceAfter)}</p>
      </div>
      {plan && (
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => actions.completePlan(plan)} className={`${btnTiny} bg-emerald-600 text-white hover:bg-emerald-700`}><Check className="h-3.5 w-3.5" /> Cumplido</button>
          <button type="button" aria-label={`Editar ${plan.description}`} onClick={() => actions.editPlan(plan)} className={`${btnTiny} text-slate-600 hover:bg-slate-100`}><Pencil className="h-3.5 w-3.5" /></button>
          <button type="button" aria-label={`Cancelar ${plan.description}`} onClick={() => actions.cancelPlan(plan)} className={`${btnTiny} text-slate-400 hover:bg-rose-50 hover:text-rose-600`}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {payment && event.actionable && (
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => actions.confirmObligation(payment)} className={`${btnTiny} bg-emerald-600 text-white hover:bg-emerald-700`}><Check className="h-3.5 w-3.5" /> Confirmar pago</button>
          <button type="button" aria-label={`Posponer recordatorio de ${payment.description}`} onClick={() => actions.postponeObligation(payment)} className={`${btnTiny} text-slate-600 hover:bg-slate-100`}><Clock className="h-3.5 w-3.5" /></button>
          <button type="button" aria-label={`Eliminar pendiente ${payment.description}`} onClick={() => actions.deleteObligation(payment)} className={`${btnTiny} text-slate-400 hover:bg-rose-50 hover:text-rose-600`}><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
      )}
    </li>
  );
}

function HistoryRow({ plan }: { plan: Plan }) {
  const income = plan.kind === "income";
  const done = plan.status === "completed";
  const differs = done && plan.actual_amount && Number(plan.actual_amount) !== Number(plan.amount);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 sm:px-6">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${done ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-400"}`}>
        {done ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-semibold ${done ? "text-slate-900" : "text-slate-500 line-through"}`}>{plan.description}</p>
        <p className="text-xs text-slate-500">
          {done
            ? `${plan.source === "payment" ? "Pago confirmado" : "Cumplido"} el ${formatDate(plan.actual_on)} · ${plan.source === "payment" ? "vencía" : "planificado para"} el ${formatDate(plan.planned_on)}`
            : `Cancelado · era para el ${formatDate(plan.planned_on)}`}
        </p>
      </div>
      <div className="text-right">
        <p className={`text-sm font-semibold tabular-nums ${done ? (income ? "text-emerald-700" : "text-slate-900") : "text-slate-400"}`}>
          {income ? "+" : "−"}{fmtBalance(done && plan.actual_amount ? plan.actual_amount : plan.amount)}
        </p>
        {differs && <p className="text-xs text-slate-400 tabular-nums">planificado {fmtBalance(plan.amount)}</p>}
      </div>
    </li>
  );
}

// ------------------------------------------------------------------------------------ panel
export function PlanningPanel({ userId, data, actions }: { userId: string; data: Dashboard; actions: PageActions }) {
  const today = ecuadorToday();
  const [view, setView] = useState<"planned" | "history">("planned");
  const [horizon, setHorizon] = useState<Horizon>("auto");
  const [withInterest, setWithInterest] = useState(true);
  const [projection, setProjection] = useState<PlanningProjection | null>(null);
  const [error, setError] = useState("");
  const sequence = useRef(0);

  const plans = data.plans;
  const obligations = data.obligations;
  const history = useMemo(() => (plans ?? []).filter((p) => p.status !== "planned"), [plans]);
  const planById = useMemo(() => new Map((plans ?? []).map((p) => [p.id, p])), [plans]);
  const paymentById = useMemo(() => new Map(obligations.map((o) => [o.id, o])), [obligations]);
  const until = untilFor(horizon, today);

  useEffect(() => {
    if (!userId || plans === null) return;
    const mine = ++sequence.current;
    const query = new URLSearchParams();
    if (until) query.set("until", until);
    if (!withInterest) query.set("interest", "0");
    api<PlanningProjection>(`${personalApi(userId)}/plans/projection${query.size ? `?${query}` : ""}`)
      .then((next) => { if (mine === sequence.current) { setProjection(next); setError(""); } })
      .catch(() => { if (mine === sequence.current) setError("No se pudo calcular la proyección. Intenta nuevamente."); });
    // `plans`/`obligations` cambian después de cada guardado (load): así la proyección se recalcula sola.
  }, [userId, plans, obligations, until, withInterest]);

  if (plans === null) {
    return (
      <Panel>
        <Empty icon={<CalendarRange className="h-6 w-6" />} title="La planificación aún no está disponible" text="Se está habilitando en el servidor. Vuelve a intentarlo en unos minutos." />
      </Panel>
    );
  }

  // La línea de tiempo sale de la proyección: planificaciones y pagos por realizar, en el orden en que
  // se aplican, agrupados por el mes en que cuentan (lo vencido cuenta hoy).
  const events = projection?.events ?? [];
  const months = new Map<string, PlanningEvent[]>();
  for (const event of events) months.set(event.appliedOn.slice(0, 7), [...(months.get(event.appliedOn.slice(0, 7)) ?? []), event]);
  const monthTotals = new Map((projection?.months ?? []).map((m) => [m.month, m]));
  const count = { expense: events.filter((e) => e.kind === "expense").length, income: events.filter((e) => e.kind === "income").length };
  const hasEvents = events.length > 0;

  const newButtons = (
    <>
      <button type="button" onClick={() => actions.newPlan("expense")} className={btnPrimary}><ArrowUpRight className="h-4 w-4" /> Planificar gasto</button>
      <button type="button" onClick={() => actions.newPlan("income")} className={btnSecondary}><ArrowDownLeft className="h-4 w-4" /> Planificar ingreso</button>
    </>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">Planificación</h2>
          <p className="mt-1 text-sm text-slate-500">
            Reserva dinero para lo que vas a pagar y anota lo que esperas recibir. Nada de esto mueve tu saldo real: cuando ocurra, márcalo como cumplido y recién ahí se registra el movimiento.
          </p>
          <p className="mt-2 flex items-start gap-2 text-sm text-slate-600">
            <BellRing aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-[#C9A24A]" />
            <span>Los gastos y pagos te llegan por WhatsApp a las 9 de la mañana: el día 1 de cada mes, lo que toca pagar ese mes, y el mismo día de cada uno.</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">{newButtons}</div>
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

      {projection && <MoneyEquation projection={projection} count={count} />}
      {projection && hasEvents && <Diagnosis projection={projection} />}

      {projection && (hasEvents || projection.interest.included) && (
        <Panel
          title="Cómo evoluciona tu saldo"
          description="Saldo personal día a día con lo planificado. Pasa el cursor para ver cada fecha."
          action={
            <>
              <label className="sr-only" htmlFor="planning-horizon">Proyectar hasta</label>
              <select id="planning-horizon" value={horizon} onChange={(e) => setHorizon(e.target.value as Horizon)} className="min-h-10 rounded-xl bg-white px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500">
                {HORIZONS.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}
              </select>
              {projection.interest.enabled && (
                <span className="flex items-center gap-2 text-sm text-slate-600">
                  <Switch checked={withInterest} onChange={setWithInterest} label="Incluir interés diario" />
                  Interés
                </span>
              )}
            </>
          }
        >
          <PlanningChart projection={projection} interestIncluded={projection.interest.included} />
          {projection.interest.included && (
            <p className="mt-3 text-xs text-slate-500">
              El interés se calcula como el banco: cada día hábil sobre el saldo de ese día{projection.interest.groupCapital > 0 && <> (más {fmtBalance(projection.interest.groupCapital)} de capital de grupos, que se asume constante)</>}; el viernes cubre tres días.
              {projection.interest.approximate && " Los feriados aún no cargados no se descuentan: la cifra puede variar unos centavos."}
            </p>
          )}
          {!projection.interest.enabled && (
            <p className="mt-3 text-xs text-slate-500">Activa el interés diario en la pestaña Interés para sumar lo que generará tu dinero.</p>
          )}
        </Panel>
      )}

      <Panel
        title={view === "planned" ? "Lo planificado" : "Historial"}
        description={view === "planned" ? (hasEvents ? `Hasta el ${formatDate(projection?.until)}, en orden de fecha, con el saldo que te quedaría después de cada uno.` : undefined) : "Lo que ya se cumplió, se confirmó o se canceló."}
        flush
        action={<Segmented label="Ver" value={view} onChange={setView} options={[{ value: "planned", label: `Planificado (${events.length})` }, { value: "history", label: "Historial" }]} />}
      >
        {view === "planned" ? (
          !projection && !error ? (
            <div className="animate-pulse space-y-3 p-5 sm:p-6" aria-label="Calculando la planificación">{[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-xl bg-slate-100" />)}</div>
          ) : hasEvents ? (
            <div>
              {[...months.entries()].map(([month, list]) => {
                const totals = monthTotals.get(month);
                return (
                  <section key={month} aria-label={monthLabel(month)}>
                    <header className="flex flex-wrap items-baseline justify-between gap-2 bg-slate-50 px-5 py-2.5 sm:px-6">
                      <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{monthLabel(month)}</h3>
                      {totals && (
                        <p className="flex flex-wrap gap-x-3 text-xs tabular-nums text-slate-500">
                          {totals.income > 0 && <span className="text-emerald-700">+{fmtBalance(totals.income)}</span>}
                          {totals.expense > 0 && <span>−{fmtBalance(totals.expense)}</span>}
                          {totals.interest > 0 && <span className="text-teal-700">+{fmtBalance(totals.interest)} interés</span>}
                          <span className={totals.endBalance < 0 ? "font-semibold text-rose-700" : "font-semibold text-slate-700"}>Fin de mes {fmtBalance(totals.endBalance)}</span>
                        </p>
                      )}
                    </header>
                    <ul className="divide-y divide-slate-100">
                      {list.map((event) => (
                        <EventRow key={event.id} event={event} actions={actions}
                          plan={event.source === "plan" ? planById.get(event.refId) : undefined}
                          payment={event.source === "payment" ? paymentById.get(event.refId) : undefined} />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          ) : (
            <Empty
              icon={<CalendarRange className="h-6 w-6" />}
              title="Aún no planificas nada"
              text="Ej.: «Matrícula, $300, 30 de noviembre» o «Arriendo, $250, cada mes». SOMA aparta ese dinero en esta vista y te dice si te alcanza cuando llegue la fecha."
              action={<div className="flex flex-wrap justify-center gap-2">{newButtons}</div>}
            />
          )
        ) : history.length ? (
          <ul className="divide-y divide-slate-100">{history.map((plan) => <HistoryRow key={plan.id} plan={plan} />)}</ul>
        ) : (
          <Empty icon={<Check className="h-6 w-6" />} title="Sin historial todavía" text="Lo que marques como cumplido o canceles aparecerá aquí." />
        )}
      </Panel>
    </div>
  );
}
