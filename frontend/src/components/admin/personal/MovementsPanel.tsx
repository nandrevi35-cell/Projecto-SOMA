"use client";

import { useMemo, useState } from "react";
import { Plus, Search, Wallet } from "lucide-react";
import { fmt, formatDayShort } from "./format";
import { MovementRow, movementMeta } from "./MovementRow";
import { btnPrimary, Empty, inputClass, Panel, Segmented } from "./ui";
import type { Dashboard, PageActions, Transaction } from "./types";

type Filter = "all" | "income" | "expense" | "interest" | "loans";

const matches = (t: Transaction, filter: Filter) => {
  if (filter === "all") return true;
  if (filter === "interest") return Boolean(t.interest_accrual_id);
  if (filter === "loans") return Boolean(t.loan_id || t.repayment_loan_id);
  const meta = movementMeta(t);
  // Ingresos/gastos "propios": sin interés (tiene su filtro) ni movimientos de préstamos.
  if (t.interest_accrual_id || t.loan_id || t.repayment_loan_id) return false;
  return meta.signedKind === filter;
};

export function MovementsPanel({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const q = search.toLocaleLowerCase();

  const days = useMemo(() => {
    const rows = data.transactions.filter((t) => matches(t, filter) && t.description.toLocaleLowerCase().includes(q));
    const groups = new Map<string, Transaction[]>();
    for (const t of rows) {
      const day = t.occurred_on.slice(0, 10);
      groups.set(day, [...(groups.get(day) ?? []), t]);
    }
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [data.transactions, filter, q]);

  const visible = days.flatMap(([, rows]) => rows);
  const net = visible.reduce((sum, t) => sum + (movementMeta(t).signedKind === "income" ? 1 : -1) * Number(t.amount), 0);

  return (
    <Panel
      title="Movimientos"
      description="Ingresos, gastos, intereses, préstamos y abonos del mes."
      flush
      action={<button type="button" onClick={actions.newMovement} className={btnPrimary}><Plus className="h-4 w-4" /> Registrar movimiento</button>}
    >
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3 sm:px-6">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input aria-label="Buscar movimientos" placeholder="Buscar descripción" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} pl-10`} />
        </div>
        <Segmented label="Tipo de movimiento" value={filter} onChange={setFilter} options={[
          { value: "all", label: "Todos" },
          { value: "income", label: "Ingresos" },
          { value: "expense", label: "Gastos" },
          { value: "interest", label: "Interés" },
          { value: "loans", label: "Préstamos" },
        ]} />
        {visible.length > 0 && (
          <p className="ml-auto text-sm text-slate-500">
            {visible.length} {visible.length === 1 ? "movimiento" : "movimientos"} ·{" "}
            <strong className={`tabular-nums ${net >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{net >= 0 ? "+" : "−"}{fmt(Math.abs(net))}</strong>
          </p>
        )}
      </div>

      {days.length ? (
        days.map(([day, rows]) => (
          <div key={day}>
            <p className="bg-slate-50/80 px-5 py-2 text-xs font-semibold capitalize text-slate-500 sm:px-6">{formatDayShort(day)}</p>
            <ul className="divide-y divide-slate-100">{rows.map((t) => <MovementRow key={t.id} transaction={t} />)}</ul>
          </div>
        ))
      ) : (
        <Empty icon={<Wallet className="h-6 w-6" />} title="Sin movimientos" text={data.transactions.length ? "Ningún movimiento coincide con el filtro." : "No hay movimientos en este mes."} />
      )}
    </Panel>
  );
}
