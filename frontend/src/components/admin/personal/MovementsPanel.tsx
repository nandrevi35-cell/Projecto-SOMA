"use client";

import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Banknote, Landmark, Plus, Search, Wallet } from "lucide-react";
import { accountBalanceSeries, accountDays, accountFlows, accountItems, accountNetByDay, accountSomaFines, type AccountItem } from "./account";
import { GroupMovementRow } from "./GroupMovementRow";
import { BalanceChart } from "./BalanceChart";
import { ecuadorToday, fmt, fmtBalance, formatDayShort, monthLabel } from "./format";
import { MovementRow } from "./MovementRow";
import { accountOf, categoryKey, flowBreakdown, monthBalanceSeries, monthFlows, ownFlow, statementDays } from "./statement";
import { FlowSummary } from "./FlowSummary";
import { Empty, inputClass } from "./ui";
import type { CashAccount, Dashboard, FlowPreset, PageActions, Transaction } from "./types";

type Filter = "all" | "income" | "expense" | "interest" | "loans" | "groups";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "income", label: "Ingresos" },
  { value: "expense", label: "Gastos" },
  { value: "interest", label: "Interés" },
  { value: "loans", label: "Préstamos" },
];
const GROUPS_FILTER: { value: Filter; label: string } = { value: "groups", label: "Grupos" };

const matches = (t: Transaction, filter: Filter, category: string | null = null) => {
  if (filter === "all") return true;
  if (filter === "groups") return false;
  if (filter === "interest") return Boolean(t.interest_accrual_id);
  if (filter === "loans") return Boolean(t.loan_id || t.repayment_loan_id);
  // Ingresos/gastos "propios": sin interés (tiene su filtro) ni movimientos de préstamos.
  return ownFlow(t) === filter && (!category || categoryKey(t) === category);
};

const isFlowFilter = (filter: Filter): filter is "income" | "expense" => filter === "income" || filter === "expense";

/** Filtro, categoría y búsqueda de Movimientos; arranca en lo que pidió el Resumen (`preset`). */
function useMovementFilters(preset: FlowPreset | null | undefined) {
  const [search, setSearch] = useState("");
  const [filter, setFilterState] = useState<Filter>(preset?.kind ?? "all");
  const [category, setCategory] = useState<string | null>(preset?.category ?? null);
  const setFilter = (next: Filter) => {
    setFilterState(next);
    setCategory(null);
  };
  return { search, setSearch, filter, setFilter, category, setCategory, q: search.toLocaleLowerCase() };
}

/** Con grupos vinculados: lo de los grupos solo pasa los filtros «Todos» y «Grupos». */
const matchesItem = (item: AccountItem, filter: Filter, q: string, category: string | null) => {
  if (item.type === "personal") return matches(item.transaction, filter, category) && item.transaction.description.toLocaleLowerCase().includes(q);
  if (filter !== "all" && filter !== "groups") return false;
  return !q || [item.row, ...item.attached].some((r) => `${r.title} ${r.detail ?? ""} ${r.groupName}`.toLocaleLowerCase().includes(q));
};

/**
 * Estado de cuenta del mes, como la app del banco: el saldo con que empezó, cómo se movió día a
 * día y, en cada movimiento, el saldo que dejó. Los saldos vienen calculados del backend.
 */
export function MovementsPanel({ data, actions, preset }: { data: Dashboard; actions: PageActions; preset?: FlowPreset | null }) {
  // Con efectivo (docs/efectivo.md) cada cuenta tiene su estado de cuenta: el banco y el efectivo.
  const [account, setAccount] = useState<CashAccount>("bank");
  const cashEnabled = Boolean(data.summary.cash_enabled);
  // Con grupos vinculados el estado de cuenta es el de TODA la cuenta del banco: lo propio, la caja
  // de los grupos y los Fondos de SOMA (`account.ts`).
  const panel = cashEnabled && account === "cash"
    ? <PersonalMovementsPanel key="cash" data={data} actions={actions} preset={preset} account="cash" />
    : data.account_statement
      ? <AccountMovementsPanel data={data} actions={actions} preset={preset} />
      : <PersonalMovementsPanel key="bank" data={data} actions={actions} preset={preset} account={cashEnabled ? "bank" : undefined} />;
  if (!cashEnabled) return panel;
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Cuenta" className="grid grid-cols-2 gap-2">
        {([
          { value: "bank" as const, label: "Cuenta del banco", amount: data.summary.bank_balance ?? data.summary.personal_balance, icon: <Landmark className="h-4 w-4" aria-hidden /> },
          { value: "cash" as const, label: "Efectivo", amount: data.summary.cash_balance ?? 0, icon: <Banknote className="h-4 w-4" aria-hidden /> },
        ]).map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={account === option.value}
            onClick={() => setAccount(option.value)}
            className={`min-h-14 rounded-2xl px-4 py-2 text-left transition ${account === option.value ? "bg-[#1E4D2B] text-white shadow-md" : "bg-white text-[#13251A] ring-1 ring-slate-900/[0.08] hover:bg-slate-50"}`}
          >
            <span className={`flex items-center gap-1.5 text-xs font-semibold ${account === option.value ? "text-[#C9A24A]" : "text-slate-500"}`}>{option.icon}{option.label}</span>
            <span className="mt-0.5 block font-display text-lg font-semibold tabular-nums">{fmtBalance(option.amount)}</span>
          </button>
        ))}
      </div>
      {panel}
    </div>
  );
}

function PersonalMovementsPanel({ data, actions, preset, account }: { data: Dashboard; actions: PageActions; preset?: FlowPreset | null; account?: CashAccount }) {
  const { search, setSearch, filter, setFilter, category, setCategory, q } = useMovementFilters(preset);

  const today = ecuadorToday();
  const currentMonth = data.month === today.slice(0, 7);
  const isCash = account === "cash";
  // Solo la cuenta elegida; Gastos e Ingresos muestran las dos (el total del mes es uno solo).
  const accountTx = useMemo(() => (account ? data.transactions.filter((t) => accountOf(t) === account) : data.transactions), [data.transactions, account]);
  const statement = isCash ? data.cash_statement : data.statement;
  const monthStart = Number(statement?.month_start ?? NaN);
  const monthEnd = Number(statement?.month_end ?? NaN);
  const hasStatement = Number.isFinite(monthStart) && Number.isFinite(monthEnd);
  const flows = useMemo(() => monthFlows(accountTx), [accountTx]);
  const allDays = useMemo(() => statementDays(accountTx), [accountTx]);
  const series = useMemo(() => (hasStatement ? monthBalanceSeries(accountTx, data.month, monthStart) : []), [accountTx, data.month, monthStart, hasStatement]);
  const monthLast = new Date(Date.UTC(+data.month.slice(0, 4), +data.month.slice(5, 7), 0)).toISOString().slice(0, 10);
  const chartUntil = currentMonth ? today : monthLast;
  const netByDay = useMemo(() => new Map(allDays.map((d) => [d.day, d.net])), [allDays]);

  const days = useMemo(() => {
    const base = isFlowFilter(filter) ? data.transactions : accountTx;
    const filtered = base.filter((t) => matches(t, filter, category) && t.description.toLocaleLowerCase().includes(q));
    return statementDays(filtered);
  }, [data.transactions, accountTx, filter, category, q]);
  // Con Gastos o Ingresos: el total de lo que se ve (respeta la búsqueda) y sus categorías.
  const breakdown = useMemo(
    () => (isFlowFilter(filter) ? flowBreakdown(data.transactions.filter((t) => t.description.toLocaleLowerCase().includes(q)), filter) : null),
    [data.transactions, filter, q],
  );
  const visibleCount = days.reduce((sum, d) => sum + d.rows.length, 0);

  return (
    <section className="min-w-0 overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
      {/* Cabecera: de cuánto a cuánto pasó el saldo este mes. */}
      <div className="bg-[#1E4D2B] px-5 pb-4 pt-5 text-[#F6F5F0] sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C9A24A]">{isCash ? "Tu efectivo" : "Estado de cuenta"}</p>
            <h2 className="mt-1 font-display text-xl font-semibold tracking-tight">{monthLabel(data.month)}</h2>
            {isCash && <button type="button" onClick={actions.setupCash} className="mt-1 min-h-9 text-xs text-white/70 underline decoration-white/30 underline-offset-4 hover:text-white">Ajustar el efectivo inicial</button>}
          </div>
          <button type="button" onClick={isCash ? actions.cashTransfer : actions.newMovement} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C9A24A] px-4 text-sm font-bold text-[#13251A] transition hover:bg-[#D6B25C]">
            {isCash ? <><ArrowLeftRight className="h-4 w-4" /> Retirar o depositar</> : <><Plus className="h-4 w-4" /> Registrar</>}
          </button>
        </div>
        {hasStatement && (
          <>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <dt className="text-xs text-white/65">Saldo al empezar</dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums">{fmtBalance(monthStart)}</dd>
              </div>
              <div className="text-right">
                <dt className="text-xs text-white/65">{currentMonth ? "Saldo hoy" : "Saldo al cerrar"}</dt>
                <dd className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white">{fmtBalance(monthEnd)}</dd>
              </div>
            </dl>
            {series.length > 1 && (
              <div className="mt-3">
                <BalanceChart
                  points={series}
                  until={chartUntil}
                  height={130}
                  theme="dark"
                  ariaLabel={`${isCash ? "Efectivo" : "Saldo"} de ${monthLabel(data.month)}: empezó en ${fmtBalance(monthStart)} y ${currentMonth ? "hoy es" : "cerró en"} ${fmtBalance(monthEnd)}.`}
                  describe={(date) => {
                    const net = netByDay.get(date);
                    return net == null ? null : `Ese día ${net >= 0 ? "entró" : "salió"} ${fmt(Math.abs(net))} neto`;
                  }}
                />
              </div>
            )}
          </>
        )}
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5"><ArrowDownLeft className="h-4 w-4 text-[#9FD3AE]" />Entró <strong className="tabular-nums">{fmt(flows.income)}</strong></span>
          <span className="inline-flex items-center gap-1.5"><ArrowUpRight className="h-4 w-4 text-[#F4B4BE]" />Salió <strong className="tabular-nums">{fmt(flows.expense)}</strong></span>
        </div>
      </div>

      {/* Buscar y filtrar. */}
      <div className="space-y-3 border-b border-slate-100 px-5 py-3 sm:flex sm:flex-wrap sm:items-center sm:gap-3 sm:space-y-0 sm:px-6">
        <div className="relative min-w-0 flex-1 sm:min-w-[14rem] sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input aria-label="Buscar movimientos" placeholder="Buscar descripción" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} pl-10 text-base sm:text-sm`} />
        </div>
        <div role="group" aria-label="Tipo de movimiento" className="-mx-5 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
          {FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              onClick={() => setFilter(option.value)}
              className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition sm:min-h-9 ${filter === option.value ? "bg-[#1E4D2B] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {breakdown && <FlowSummary breakdown={breakdown} month={data.month} category={category} onCategory={setCategory} />}

      {days.length ? (
        <>
          {days.map((d) => (
            <div key={d.day}>
              <p className="bg-[#F6F5F0] px-5 py-2 text-xs font-semibold capitalize text-[#13251A]/70 sm:px-6">{formatDayShort(d.day)}</p>
              <ul className="divide-y divide-slate-100">{d.rows.map((t) => <MovementRow key={t.id} transaction={t} showBalance />)}</ul>
            </div>
          ))}
          <p className="px-5 py-3 text-center text-xs text-slate-500 sm:px-6">
            {visibleCount} {visibleCount === 1 ? "movimiento" : "movimientos"}
            {hasStatement && filter === "all" && !q ? ` · el mes empezó con ${fmtBalance(monthStart)}` : ""}
          </p>
        </>
      ) : (
        <Empty icon={<Wallet className="h-6 w-6" />} title="Sin movimientos" text={accountTx.length ? "Ningún movimiento coincide con el filtro." : isCash ? "No anotaste efectivo este mes. Al registrar un gasto elige «Efectivo»." : "No hay movimientos en este mes."} />
      )}
    </section>
  );
}

/** Estado de cuenta de la cuenta del banco con grupos vinculados: cada pago de los socios a la vista. */
function AccountMovementsPanel({ data, actions, preset }: { data: Dashboard; actions: PageActions; preset?: FlowPreset | null }) {
  const statement = data.account_statement!;
  const { search, setSearch, filter, setFilter, category, setCategory, q } = useMovementFilters(preset);

  const today = ecuadorToday();
  const currentMonth = data.month === today.slice(0, 7);
  const monthStart = statement.month_start;
  const monthEnd = statement.month_end;
  const items = useMemo(() => accountItems(statement.rows, data.transactions), [statement.rows, data.transactions]);
  const flows = useMemo(() => accountFlows(statement.rows), [statement.rows]);
  const somaFines = useMemo(() => accountSomaFines(statement.rows), [statement.rows]);
  const series = useMemo(() => accountBalanceSeries(items, data.month, monthStart), [items, data.month, monthStart]);
  const netByDay = useMemo(() => accountNetByDay(statement.rows), [statement.rows]);
  const monthLast = new Date(Date.UTC(+data.month.slice(0, 4), +data.month.slice(5, 7), 0)).toISOString().slice(0, 10);
  const chartUntil = currentMonth ? today : monthLast;
  const days = useMemo(() => accountDays(items.filter((item) => matchesItem(item, filter, q, category))), [items, filter, q, category]);
  // Gastos e Ingresos: lo propio de las dos cuentas (banco y efectivo), como el total de arriba.
  const flowDays = useMemo(
    () => (isFlowFilter(filter) && data.summary.cash_enabled ? statementDays(data.transactions.filter((t) => matches(t, filter, category) && t.description.toLocaleLowerCase().includes(q))) : null),
    [data.transactions, data.summary.cash_enabled, filter, category, q],
  );
  const breakdown = useMemo(
    () => (isFlowFilter(filter) ? flowBreakdown(data.transactions.filter((t) => t.description.toLocaleLowerCase().includes(q)), filter) : null),
    [data.transactions, filter, q],
  );
  const visibleCount = days.reduce((sum, d) => sum + d.items.length, 0);
  const filters = [...FILTERS, GROUPS_FILTER];

  return (
    <section className="min-w-0 overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
      <div className="bg-[#1E4D2B] px-5 pb-4 pt-5 text-[#F6F5F0] sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C9A24A]">Estado de cuenta</p>
            <h2 className="mt-1 font-display text-xl font-semibold tracking-tight">{monthLabel(data.month)}</h2>
            <p className="mt-0.5 text-xs text-white/65">Toda la cuenta: tu dinero, la caja de los grupos y los Fondos de SOMA.</p>
          </div>
          <button type="button" onClick={actions.newMovement} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C9A24A] px-4 text-sm font-bold text-[#13251A] transition hover:bg-[#D6B25C]">
            <Plus className="h-4 w-4" /> Registrar
          </button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <dt className="text-xs text-white/65">Saldo al empezar</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">{fmtBalance(monthStart)}</dd>
          </div>
          <div className="text-right">
            <dt className="text-xs text-white/65">{currentMonth ? "Saldo hoy" : "Saldo al cerrar"}</dt>
            <dd className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white">{fmtBalance(monthEnd)}</dd>
          </div>
        </dl>
        {series.length > 1 && (
          <div className="mt-3">
            <BalanceChart
              points={series}
              until={chartUntil}
              height={130}
              theme="dark"
              ariaLabel={`Saldo de la cuenta en ${monthLabel(data.month)}: empezó en ${fmtBalance(monthStart)} y ${currentMonth ? "hoy es" : "cerró en"} ${fmtBalance(monthEnd)}.`}
              describe={(date) => {
                const net = netByDay.get(date);
                return net == null ? null : `Ese día ${net >= 0 ? "entró" : "salió"} ${fmt(Math.abs(net))} neto`;
              }}
            />
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5"><ArrowDownLeft className="h-4 w-4 text-[#9FD3AE]" />Entró <strong className="tabular-nums">{fmt(flows.income)}</strong></span>
          <span className="inline-flex items-center gap-1.5"><ArrowUpRight className="h-4 w-4 text-[#F4B4BE]" />Salió <strong className="tabular-nums">{fmt(flows.expense)}</strong></span>
        </div>
        {(flows.groupsIncome > 0 || flows.groupsExpense > 0 || somaFines > 0) && (
          <p className="mt-1.5 text-xs text-white/65">
            De los grupos: +{fmt(flows.groupsIncome)} / −{fmt(flows.groupsExpense)}
            {somaFines > 0 && <> · <Landmark aria-hidden className="inline h-3 w-3 align-[-1px]" /> {fmt(somaFines)} de multas pasaron al Fondo SOMA (no cambian el saldo)</>}
          </p>
        )}
      </div>

      <div className="space-y-3 border-b border-slate-100 px-5 py-3 sm:flex sm:flex-wrap sm:items-center sm:gap-3 sm:space-y-0 sm:px-6">
        <div className="relative min-w-0 flex-1 sm:min-w-[14rem] sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input aria-label="Buscar movimientos" placeholder="Buscar descripción o socio" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} pl-10 text-base sm:text-sm`} />
        </div>
        <div role="group" aria-label="Tipo de movimiento" className="-mx-5 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
          {filters.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              onClick={() => setFilter(option.value)}
              className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition sm:min-h-9 ${filter === option.value ? "bg-[#1E4D2B] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {breakdown && <FlowSummary breakdown={breakdown} month={data.month} category={category} onCategory={setCategory} />}

      {flowDays ? (
        flowDays.length ? flowDays.map((d) => (
          <div key={d.day}>
            <p className="bg-[#F6F5F0] px-5 py-2 text-xs font-semibold capitalize text-[#13251A]/70 sm:px-6">{formatDayShort(d.day)}</p>
            <ul className="divide-y divide-slate-100">{d.rows.map((t) => <MovementRow key={t.id} transaction={t} />)}</ul>
          </div>
        )) : <Empty icon={<Wallet className="h-6 w-6" />} title="Sin movimientos" text="Ningún movimiento coincide con el filtro." />
      ) : days.length ? (
        <>
          {days.map((d) => (
            <div key={d.day}>
              <p className="bg-[#F6F5F0] px-5 py-2 text-xs font-semibold capitalize text-[#13251A]/70 sm:px-6">{formatDayShort(d.day)}</p>
              <ul className="divide-y divide-slate-100">
                {d.items.map((item) => item.type === "personal"
                  ? <MovementRow key={item.id} transaction={item.transaction} showBalance />
                  : <GroupMovementRow key={item.id} row={item.row} attached={item.attached} />)}
              </ul>
            </div>
          ))}
          <p className="px-5 py-3 text-center text-xs text-slate-500 sm:px-6">
            {visibleCount} {visibleCount === 1 ? "movimiento" : "movimientos"}
            {filter === "all" && !q ? ` · el mes empezó con ${fmtBalance(monthStart)}` : ""}
          </p>
        </>
      ) : (
        <Empty icon={<Wallet className="h-6 w-6" />} title="Sin movimientos" text={items.length ? "Ningún movimiento coincide con el filtro." : "No hay movimientos en este mes."} />
      )}
    </section>
  );
}
