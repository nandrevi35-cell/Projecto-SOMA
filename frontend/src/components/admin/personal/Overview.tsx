"use client";

import { AlertCircle, ArrowDownLeft, ArrowUpRight, BellRing, Check, HandCoins, Layers, Receipt, Sprout, Wallet } from "lucide-react";
import { daysLabel, ecuadorToday, fmt, formatDate, formatDayShort, formatRatePct } from "./format";
import { MovementRow } from "./MovementRow";
import { Badge, btnGhost, btnPrimary, btnSecondary, btnTiny, Empty, Eyebrow, Panel, SparkBars, Stat } from "./ui";
import type { Dashboard, PageActions } from "./types";

// ------------------------------------------------------------------------- saldo total
function BalanceHero({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const personal = data.summary.personal_balance;
  const capital = data.summary.linked_capital;
  const total = data.summary.balance;
  const positive = Math.max(personal, 0) + Math.max(capital, 0);
  const personalShare = positive > 0 ? (Math.max(personal, 0) / positive) * 100 : 100;
  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 p-6 text-white shadow-lg shadow-emerald-950/20 sm:p-8">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-teal-400/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-16 h-64 w-64 rounded-full bg-emerald-400/10 blur-3xl" />
      <div className="relative">
        <Eyebrow className="!text-emerald-200/80">Total bajo gestión</Eyebrow>
        <p className="mt-3 text-4xl font-semibold tabular-nums tracking-tight sm:text-5xl">{fmt(total)}</p>
        <p className="mt-1.5 text-sm text-emerald-100/70">Tu dinero personal más el capital de los grupos que administras.</p>

        <div className="mt-7" role="img" aria-label={`Dinero personal ${fmt(personal)} y capital de grupos ${fmt(capital)}`}>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-white/10">
            <div className="bg-emerald-300" style={{ width: `${personalShare}%` }} />
            <div className="bg-teal-200/70" style={{ width: `${100 - personalShare}%` }} />
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4">
          <div>
            <dt className="flex items-center gap-2 text-xs text-emerald-100/70"><span className="h-2 w-2 rounded-full bg-emerald-300" />Dinero personal</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{fmt(personal)}</dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 text-xs text-emerald-100/70"><span className="h-2 w-2 rounded-full bg-teal-200/70" />Capital de grupos</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{fmt(capital)}</dd>
          </div>
        </dl>
        <div className="mt-6 flex flex-wrap gap-2">
          <button type="button" onClick={actions.newMovement} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-50">
            <Wallet className="h-4 w-4" /> Registrar movimiento
          </button>
          <button type="button" onClick={actions.manageGroups} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/15">
            <Layers className="h-4 w-4" /> Grupos vinculados ({data.linked_groups.length})
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------- interés de hoy
function InterestSnapshot({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const interest = data.interest;
  if (!interest) return null;
  const { settings, summary } = interest;

  if (!settings.enabled) {
    return (
      <div className="flex flex-col justify-between rounded-3xl bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
        <div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-50 text-teal-700"><Sprout className="h-5 w-5" /></span>
          <h3 className="mt-4 text-lg font-semibold tracking-tight text-slate-900">Interés diario</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
            Si tu dinero está en una cuenta de interés flexible, SOMA registra cada día hábil el interés como ingreso, con el mismo cálculo que hace el banco.
          </p>
        </div>
        <button type="button" onClick={() => actions.goTo("interest")} className={`${btnPrimary} mt-5 w-full`}>Activar interés diario</button>
      </div>
    );
  }

  const bars = [...interest.accruals].reverse().slice(-14);
  return (
    <div className="flex flex-col rounded-3xl bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>{summary.next ? "Próximo interés" : "Interés"}</Eyebrow>
        <Badge tone="teal"><Sprout className="h-3 w-3" /> {formatRatePct(settings.effectiveRate)} efectiva</Badge>
      </div>
      {summary.next ? (
        <>
          <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-teal-700">+{fmt(summary.next.estimatedAmount)}</p>
          <p className="mt-1 text-xs text-slate-500">
            Del {formatDayShort(summary.next.accrualOn)} · {daysLabel(summary.next.days)} · base {fmt(summary.next.baseBalance)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">Se entrega a las 00:30 del día siguiente.</p>
        </>
      ) : (
        <p className="mt-3 text-sm text-slate-500">Empieza el {formatDate(settings.startOn)}.</p>
      )}
      <div className="mt-4">
        {bars.length > 1 ? (
          <SparkBars values={bars.map((a) => a.recordedAmount || a.computedAmount)} labels={bars.map((a) => `${formatDayShort(a.accrualOn)}: ${fmt(a.recordedAmount || a.computedAmount)}`)} ariaLabel="Interés devengado en los últimos días" />
        ) : (
          <div className="h-16 rounded-xl border border-dashed border-slate-200" aria-hidden />
        )}
      </div>
      <dl className="mt-auto grid grid-cols-2 gap-3 pt-4 text-sm">
        <div><dt className="text-xs text-slate-500">Este mes</dt><dd className="font-semibold tabular-nums text-slate-900">{fmt(summary.monthTotal)}</dd></div>
        <div><dt className="text-xs text-slate-500">Acumulado</dt><dd className="font-semibold tabular-nums text-slate-900">{fmt(summary.lifetimeTotal)}</dd></div>
      </dl>
      <button type="button" onClick={() => actions.goTo("interest")} className={`${btnSecondary} mt-4 w-full`}>Ver detalle del interés</button>
    </div>
  );
}

// --------------------------------------------------------------------------- atención
function Attention({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const today = ecuadorToday();
  const due = data.obligations.filter((o) => o.kind === "expense" && o.due_on.slice(0, 10) <= today);
  const loans = data.loans.filter((l) => l.reminder_due);
  const nothing = due.length === 0 && loans.length === 0;
  return (
    <Panel title="Requiere atención" description="Pagos vencidos y cobros por recordar." flush>
      {nothing ? (
        <Empty icon={<Check className="h-6 w-6" />} title="Todo al día" text="No tienes pagos vencidos ni cobros pendientes de recordar." />
      ) : (
        <ul className="divide-y divide-slate-100">
          {due.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5 sm:px-6">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><AlertCircle className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900">{o.description}</p>
                <p className="text-xs text-slate-500">Vence {formatDayShort(o.due_on)}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums text-slate-900">{fmt(o.amount)}</p>
              <button type="button" className={`${btnTiny} bg-emerald-600 text-white hover:bg-emerald-700`} onClick={() => actions.confirmObligation(o)}>Confirmar pago</button>
            </li>
          ))}
          {loans.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5 sm:px-6">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><BellRing className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900">{l.borrower_name}</p>
                <p className="text-xs text-slate-500">Recordar el cobro</p>
              </div>
              <p className="text-sm font-semibold tabular-nums text-violet-700">{fmt(l.outstanding_amount)}</p>
              <button type="button" className={`${btnTiny} bg-violet-600 text-white hover:bg-violet-700`} onClick={() => actions.loanPayment(l)}>Registrar abono</button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------- resumen
export function Overview({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const summary = data.summary;
  const interestMonth = data.interest?.summary.monthTotal ?? 0;
  // Ingresos propios: sin los abonos de préstamos que te devuelven (eso es capital, no ingreso).
  const income = Number(summary.income) - Number(summary.loan_recovered);
  const expense = Number(summary.expense);
  const net = income - expense;
  // Por pagar: los pagos por realizar (vencimiento actual) y los gastos planificados.
  const plannedExpenses = (data.plans ?? []).filter((p) => p.status === "planned" && p.kind === "expense");
  const payablesTotal = data.obligations.filter((o) => o.kind === "expense").reduce((sum, o) => sum + Number(o.amount), 0)
    + plannedExpenses.reduce((sum, p) => sum + Number(p.amount), 0);
  const receivablesTotal = data.loans.reduce((sum, l) => sum + Number(l.outstanding_amount), 0);
  const payablesCount = data.obligations.filter((o) => o.kind === "expense").length + plannedExpenses.length;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3"><BalanceHero data={data} actions={actions} /></div>
        <div className="lg:col-span-2"><InterestSnapshot data={data} actions={actions} /></div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Ingresos del mes" tone="emerald" icon={<ArrowDownLeft className="h-4 w-4" />} value={fmt(income)}
          hint={interestMonth > 0 ? `Incluye ${fmt(interestMonth)} de interés` : "Sin contar abonos de préstamos"} />
        <Stat label="Gastos del mes" tone="rose" icon={<ArrowUpRight className="h-4 w-4" />} value={fmt(expense)}
          hint={<span className={net >= 0 ? "text-emerald-700" : "text-rose-700"}>Neto {net >= 0 ? "+" : "−"}{fmt(Math.abs(net))}</span>} />
        <button type="button" onClick={() => actions.goTo("planning")} className="text-left">
          <Stat label="Por pagar" tone="amber" icon={<Receipt className="h-4 w-4" />} value={fmt(payablesTotal)}
            hint={payablesCount ? `${payablesCount} ${payablesCount === 1 ? "pago pendiente" : "pagos pendientes"}` : "Sin pagos pendientes"} />
        </button>
        <button type="button" onClick={() => actions.goTo("receivables")} className="text-left">
          <Stat label="Por cobrar" tone="violet" icon={<HandCoins className="h-4 w-4" />} value={fmt(receivablesTotal)}
            hint={data.loans.length ? `${data.loans.length} ${data.loans.length === 1 ? "préstamo activo" : "préstamos activos"}` : "Sin préstamos activos"} />
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Attention data={data} actions={actions} />
        <Panel title="Últimos movimientos" description="Lo más reciente del mes seleccionado." flush
          action={<button type="button" className={btnGhost} onClick={() => actions.goTo("movements")}>Ver todos</button>}>
          {data.transactions.length ? (
            <ul className="divide-y divide-slate-100">
              {data.transactions.slice(0, 6).map((t) => <MovementRow key={t.id} transaction={t} />)}
            </ul>
          ) : (
            <Empty icon={<Wallet className="h-6 w-6" />} title="Sin movimientos este mes" text="Registra un ingreso o un gasto para empezar." />
          )}
        </Panel>
      </div>
    </div>
  );
}
