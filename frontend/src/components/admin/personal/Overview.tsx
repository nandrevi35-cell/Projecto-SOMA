"use client";

import { AlertCircle, ArrowLeftRight, Banknote, BellRing, ChevronRight, Target, Check, HandCoins, Landmark, ListOrdered, Receipt, Sprout, Wallet } from "lucide-react";
import { BalanceChart } from "./BalanceChart";
import { goalSentence } from "./GoalsPanel";
import { balanceHistory, expensesByCategory, recentWithoutInterest } from "./statement";
import { daysLabel, ecuadorToday, fmt, fmtBalance, formatDate, formatDayShort, formatRatePct, monthLabel } from "./format";

const formatMonthShort = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString("es-EC", { month: "long" });
import { MovementRow } from "./MovementRow";
import { GroupMovementRow } from "./GroupMovementRow";
import { accountItems, recentAccountItems } from "./account";
import { Badge, btnGhost, btnPrimary, btnSecondary, btnTiny, Empty, Eyebrow, Panel, SparkBars, Stat } from "./ui";
import type { Dashboard, PageActions } from "./types";

// ------------------------------------------------------------------------- saldo total
/**
 * El saldo, con la gráfica de los últimos seis meses como protagonista. Si no hay grupos
 * vinculados (lo normal para un socio) se habla solo de "tu saldo", sin "capital de grupos".
 */
function BalanceHero({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const personal = data.summary.personal_balance;
  const capital = data.summary.linked_capital;
  const total = data.summary.balance;
  const withGroups = data.linked_groups.length > 0;
  // Con grupos vinculados la gráfica es la de TODA la cuenta (lo que dice el banco), no solo lo propio.
  const accountHistory = data.account_statement?.history;
  const wholeAccount = Boolean(accountHistory?.length);
  const history = wholeAccount ? accountHistory! : balanceHistory(data.balance_history);
  const first = history[0];
  // Efectivo (docs/efectivo.md): la gráfica es la del banco; el dinero propio suma los dos.
  const cashEnabled = Boolean(data.summary.cash_enabled);
  const bank = data.summary.bank_balance ?? personal;
  const cash = data.summary.cash_balance ?? 0;
  // La gráfica es de la cuenta del banco: su punto final no lleva el efectivo.
  const current = wholeAccount ? total - cash : cashEnabled ? bank : personal;
  const change = first ? current - first.balance : 0;
  const somaFund = data.summary.soma_fund ?? 0;
  // Tres partes del total: dinero propio, caja de los grupos y Fondos de SOMA (multas).
  const parts = [
    { key: "own", label: "Dinero propio", value: personal, dot: "bg-[#F6F5F0]" },
    { key: "groups", label: "Grupos gestionados", value: capital, dot: "bg-[#C9A24A]" },
    { key: "soma", label: "Fondos de SOMA", value: somaFund, dot: "bg-[#9FD3AE]" },
  ];
  const positive = parts.reduce((sum, part) => sum + Math.max(part.value, 0), 0);
  return (
    <div className="relative overflow-hidden rounded-3xl bg-[#1E4D2B] p-5 text-[#F6F5F0] shadow-lg shadow-[#13251A]/20 sm:p-7">
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-[#C9A24A]/15 blur-3xl" />
      <div className="relative">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C9A24A]">{withGroups ? "Total bajo gestión" : "Tu saldo"}</p>
        <p className="mt-2 font-display text-4xl font-semibold tabular-nums tracking-tight sm:text-5xl">{fmtBalance(total)}</p>
        <p className="mt-1 text-sm text-white/65">
          {withGroups ? "Tu dinero, la caja de los grupos que administras y los fondos de SOMA." : "Lo que tienes hoy, según tus movimientos."}
        </p>

        {history.length > 1 && (
          <div className="mt-5">
            <div className="mb-1 flex items-baseline justify-between gap-3 text-xs text-white/65">
              <span>{wholeAccount ? "Saldo de la cuenta" : cashEnabled ? "Tu cuenta del banco" : withGroups ? "Tu dinero personal" : "Tu saldo"} desde {formatMonthShort(first.date)}</span>
              <span className={`font-semibold tabular-nums ${change >= 0 ? "text-[#9FD3AE]" : "text-[#F4B4BE]"}`}>{change >= 0 ? "+" : "−"}{fmt(Math.abs(change))}</span>
            </div>
            <BalanceChart
              points={history}
              until={ecuadorToday()}
              height={150}
              theme="dark"
              ariaLabel={`${wholeAccount ? "Saldo de la cuenta" : "Saldo personal"} desde ${formatMonthShort(first.date)}: pasó de ${fmtBalance(first.balance)} a ${fmtBalance(current)}.`}
            />
          </div>
        )}

        {cashEnabled && !withGroups && (
          <dl aria-label="Dónde está tu dinero propio" className="mt-4 grid grid-cols-2 gap-2">
            {[
              { label: "En el banco", value: bank, icon: <Landmark className="h-4 w-4" aria-hidden /> },
              { label: "En efectivo", value: cash, icon: <Banknote className="h-4 w-4" aria-hidden /> },
            ].map((part) => (
              <div key={part.label} className="rounded-2xl bg-white/10 px-3.5 py-2.5 ring-1 ring-white/10">
                <dt className="flex items-center gap-1.5 text-xs text-white/70">{part.icon}{part.label}</dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums">{fmtBalance(part.value)}</dd>
              </div>
            ))}
          </dl>
        )}

        {withGroups && (
          <div className="mt-4">
            <div role="img" aria-label={parts.map((part) => `${part.label} ${fmt(part.value)}`).join(", ")} className="flex h-2 overflow-hidden rounded-full bg-white/10">
              {parts.map((part) => (
                <div key={part.key} className={part.dot} style={{ width: `${positive > 0 ? (Math.max(part.value, 0) / positive) * 100 : part.key === "own" ? 100 : 0}%` }} />
              ))}
            </div>
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-3 [&>*]:min-w-[8.5rem] [&>*]:flex-1">
              {parts.map((part) => (
                <div key={part.key}>
                  <dt className="flex items-center gap-2 text-xs text-white/65"><span className={`h-2 w-2 rounded-full ${part.dot}`} />{part.label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">
                    {part.key === "soma" && (data.soma_fund_movements?.length ?? 0) > 0 ? (
                      <button type="button" onClick={() => actions.goTo("somaFund")} className="underline decoration-white/30 underline-offset-4 hover:decoration-white">{fmtBalance(part.value)}</button>
                    ) : fmtBalance(part.value)}
                  </dd>
                  {part.key === "own" && cashEnabled && (
                    <dd className="mt-0.5 flex flex-wrap gap-x-2 text-xs tabular-nums text-white/65">
                      <span className="inline-flex items-center gap-1"><Landmark className="h-3 w-3" aria-hidden />{fmtBalance(bank)} en el banco</span>
                      <span className="inline-flex items-center gap-1"><Banknote className="h-3 w-3" aria-hidden />{fmtBalance(cash)} en efectivo</span>
                    </dd>
                  )}
                </div>
              ))}
            </dl>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={actions.newMovement} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C9A24A] px-4 text-sm font-bold text-[#13251A] transition hover:bg-[#D6B25C]">
            <Wallet className="h-4 w-4" /> Registrar movimiento
          </button>
          <button type="button" onClick={() => actions.goTo("movements")} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/15">
            <ListOrdered className="h-4 w-4" /> Estado de cuenta
          </button>
          {cashEnabled && (
            <button type="button" onClick={actions.cashTransfer} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/15">
              <ArrowLeftRight className="h-4 w-4" /> Retirar o depositar
            </button>
          )}
        </div>
        {!cashEnabled && (
          <button type="button" onClick={actions.setupCash} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm text-white/75 underline decoration-white/30 underline-offset-4 hover:text-white">
            <Banknote className="h-4 w-4" aria-hidden /> ¿Tienes dinero en efectivo? Anótalo también
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------- el mes: entró, salió y en qué
/**
 * El mes en una tarjeta: lo que entró contra lo que salió (dos barras en la misma escala) y en qué
 * se fue el dinero, por categoría (barras de un solo tono: rosa = gastos, de mayor a menor).
 */
function MonthFlow({ data, actions, income, expense, interestMonth }: { data: Dashboard; actions: PageActions; income: number; expense: number; interestMonth: number }) {
  const { slices } = expensesByCategory(data.transactions);
  const top = slices[0]?.amount ?? 0;
  const scale = Math.max(income, expense, 0.01);
  const net = income - expense;
  return (
    <Panel title="¿Cómo va tu mes?" description={monthLabel(data.month)}>
      <div className="space-y-3">
        {/* Tocar «Entró» o «Salió» abre Movimientos con solo esos movimientos y su total. */}
        {[
          { kind: "income" as const, label: "Entró", value: income, bar: "bg-emerald-500", hint: interestMonth > 0 ? `con ${fmt(interestMonth)} de interés` : null },
          { kind: "expense" as const, label: "Salió", value: expense, bar: "bg-rose-500", hint: null },
        ].map((row) => (
          <button
            key={row.label}
            type="button"
            onClick={() => actions.showFlow(row.kind)}
            aria-label={`${row.label} ${fmt(row.value)}: ver ${row.kind === "income" ? "los ingresos" : "los gastos"} del mes`}
            className="group -mx-2 block w-[calc(100%+1rem)] rounded-xl px-2 py-1 text-left transition hover:bg-slate-50"
          >
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium text-slate-700">{row.label} {row.hint && <span className="text-xs font-normal text-slate-500">{row.hint}</span>}</span>
              <span className="inline-flex items-center gap-1.5">
                <strong className="tabular-nums text-slate-900">{fmt(row.value)}</strong>
                <ChevronRight aria-hidden className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5" />
              </span>
            </div>
            <div className="mt-1.5 h-3 rounded-full bg-slate-100">
              <div className={`h-3 rounded-full ${row.bar}`} style={{ width: `${row.value > 0 ? Math.max(2, (row.value / scale) * 100) : 0}%` }} />
            </div>
          </button>
        ))}
        <p className={`rounded-2xl px-3.5 py-2.5 text-sm ${net >= 0 ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>
          {net >= 0 ? "Te quedan " : "Gastaste más de lo que entró: "}<strong className="tabular-nums">{net >= 0 ? "+" : "−"}{fmt(Math.abs(net))}</strong>{net >= 0 ? " este mes." : "."}
        </p>
      </div>

      <h3 className="mt-6 text-sm font-semibold text-slate-900">¿En qué se fue?</h3>
      {slices.length ? (
        <ul className="mt-3 space-y-3" aria-label="Gastos del mes por categoría">
          {slices.map((slice) => (
            <li key={slice.key}>
              {/* Cada categoría abre sus gastos uno por uno, con el total. */}
              <button
                type="button"
                onClick={() => actions.showFlow("expense", slice.key)}
                aria-label={`${slice.name}: ${fmt(slice.amount)}. Ver estos gastos`}
                className="group -mx-2 block w-[calc(100%+1rem)] rounded-xl px-2 py-1 text-left transition hover:bg-slate-50"
              >
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-slate-700">{slice.name}</span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 tabular-nums text-slate-900">
                    <strong className="font-semibold">{fmt(slice.amount)}</strong> <span className="text-xs text-slate-500">{Math.round(slice.share * 100)} %</span>
                    <ChevronRight aria-hidden className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5" />
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100">
                  <div className="h-2 rounded-full bg-rose-400" style={{ width: `${top > 0 ? Math.max(2, (slice.amount / top) * 100) : 0}%` }} />
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-200 px-4 py-3">
          <p className="text-sm text-slate-500">Aún no hay gastos este mes.</p>
          <button type="button" className={btnSecondary} onClick={actions.newMovement}>Registrar gasto</button>
        </div>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------------------------ metas
/** Las metas en corto: avance de cada una (barra dorada) y el dinero libre. */
function GoalsSnapshot({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const block = data.goals;
  if (!block) return null;
  if (!block.goals.length) {
    return (
      <button type="button" onClick={actions.newGoal} className="flex w-full items-center gap-4 rounded-3xl bg-[#F6F5F0] p-5 text-left ring-1 ring-[#1E4D2B]/10 transition hover:bg-[#EEF4EF]">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#C9A24A] text-[#13251A]"><Target className="h-5 w-5" /></span>
        <span className="min-w-0">
          <span className="block font-semibold text-[#13251A]">¿Ahorras para algo?</span>
          <span className="block text-sm text-slate-600">Crea una meta y te decimos cuánto apartar cada mes.</span>
        </span>
      </button>
    );
  }
  return (
    <div className="rounded-3xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06] sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <Eyebrow>Tus metas</Eyebrow>
        <button type="button" onClick={() => actions.goTo("goals")} className="-my-2 min-h-11 text-sm font-semibold text-[#1E4D2B] hover:underline">Ver metas</button>
      </div>
      <ul className="mt-3 space-y-3.5">
        {block.goals.slice(0, 3).map((goal) => (
          <li key={goal.id}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-semibold text-[#13251A]">{goal.name}</span>
              <span className="shrink-0 tabular-nums text-slate-600"><strong className="text-slate-900">{fmt(goal.plan.saved)}</strong> de {fmt(goal.target_amount)}</span>
            </div>
            <div className="mt-1.5 h-2.5 rounded-full bg-[#EFE7D2]">
              <div className="h-2.5 rounded-full bg-[#C9A24A]" style={{ width: `${Math.max(goal.plan.progress > 0 ? 3 : 0, goal.plan.progress * 100)}%` }} />
            </div>
            <p className="mt-1 text-xs text-slate-500">{goalSentence(goal)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 border-t border-slate-100 pt-3 text-sm text-slate-600">
        Libre para gastar: <strong className="tabular-nums text-[#1E4D2B]">{fmtBalance(block.free)}</strong>
        <span className="text-slate-400"> · apartado {fmt(block.totalSaved)}</span>
      </p>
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
  const recent = recentWithoutInterest(data.transactions);
  // Con grupos vinculados, los últimos movimientos son los de toda la cuenta: también los pagos de
  // los grupos, cada uno con el saldo real de la cuenta que dejó.
  const recentAccount = data.account_statement ? recentAccountItems(accountItems(data.account_statement.rows, data.transactions)) : null;
  const recentInterest = recentAccount ? recentAccount.interest : recent.interest;
  const interestMonth = data.interest?.summary.monthTotal ?? 0;
  // Ingresos propios: sin los abonos de préstamos que te devuelven (eso es capital, no ingreso).
  const income = Number(summary.income) - Number(summary.loan_recovered);
  const expense = Number(summary.expense);
  // Por pagar: los pagos por realizar (vencimiento actual) y los gastos planificados.
  const plannedExpenses = (data.plans ?? []).filter((p) => p.status === "planned" && p.kind === "expense");
  const payablesTotal = data.obligations.filter((o) => o.kind === "expense").reduce((sum, o) => sum + Number(o.amount), 0)
    + plannedExpenses.reduce((sum, p) => sum + Number(p.amount), 0);
  const receivablesTotal = data.loans.reduce((sum, l) => sum + Number(l.outstanding_amount), 0);
  const payablesCount = data.obligations.filter((o) => o.kind === "expense").length + plannedExpenses.length;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-5 [&>*]:min-w-0">
        <div className="lg:col-span-3"><BalanceHero data={data} actions={actions} /></div>
        <div className="space-y-6 lg:col-span-2">
          <GoalsSnapshot data={data} actions={actions} />
          <InterestSnapshot data={data} actions={actions} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-5 [&>*]:min-w-0">
        <div className="lg:col-span-3"><MonthFlow data={data} actions={actions} income={income} expense={expense} interestMonth={interestMonth} /></div>
        <div className="grid grid-cols-2 content-start gap-4 lg:col-span-2 lg:grid-cols-1">
          <button type="button" onClick={() => actions.goTo("planning")} className="min-w-0 text-left">
            <Stat label="Por pagar" tone="amber" icon={<Receipt className="h-4 w-4" />} value={fmt(payablesTotal)}
              hint={payablesCount ? `${payablesCount} ${payablesCount === 1 ? "pago pendiente" : "pagos pendientes"}` : "Sin pagos pendientes"} />
          </button>
          <button type="button" onClick={() => actions.goTo("receivables")} className="min-w-0 text-left">
            <Stat label="Por cobrar" tone="violet" icon={<HandCoins className="h-4 w-4" />} value={fmt(receivablesTotal)}
              hint={data.loans.length ? `${data.loans.length} ${data.loans.length === 1 ? "préstamo activo" : "préstamos activos"}` : "Sin préstamos activos"} />
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Attention data={data} actions={actions} />
        <Panel title="Últimos movimientos" description={recentAccount ? "De toda la cuenta, con el saldo que dejó cada uno." : "Con el saldo que dejó cada uno."} flush
          action={<button type="button" className={btnGhost} onClick={() => actions.goTo("movements")}>Ver todos</button>}>
          {(recentAccount ? recentAccount.items.length || recentInterest : data.transactions.length) ? (
            <ul className="divide-y divide-slate-100">
              {recentAccount
                ? recentAccount.items.map((item) => item.type === "personal"
                  ? <MovementRow key={item.id} transaction={item.transaction} showBalance />
                  : <GroupMovementRow key={item.id} row={item.row} attached={item.attached} />)
                : recent.rows.map((t) => <MovementRow key={t.id} transaction={t} showBalance />)}
              {recentInterest && (
                <li className="flex items-center gap-3 px-5 py-3 sm:px-6">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><Sprout className="h-4 w-4" /></span>
                  <p className="min-w-0 flex-1 text-sm text-slate-600">Interés del mes <span className="text-xs text-slate-500">· {recentInterest.count} {recentInterest.count === 1 ? "día" : "días"}</span></p>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-teal-700">+{fmt(recentInterest.total)}</p>
                </li>
              )}
            </ul>
          ) : (
            <Empty icon={<Wallet className="h-6 w-6" />} title="Sin movimientos este mes" text="Registra un ingreso o un gasto para empezar." />
          )}
        </Panel>
      </div>
    </div>
  );
}
