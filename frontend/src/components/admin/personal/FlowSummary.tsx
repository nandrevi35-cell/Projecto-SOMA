"use client";

import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { fmt, monthLabel } from "./format";
import type { FlowBreakdown } from "./statement";

/**
 * Cabecera de los filtros Gastos / Ingresos de Movimientos: el total de lo que se ve, cuántos
 * movimientos son y sus categorías como chips (tocar una deja solo esa). El préstamo a otros y el
 * interés del banco no son gasto ni ingreso propio: se aclaran en una línea aparte para que el total
 * cuadre con «Entró» y «Salió».
 */
export function FlowSummary({ breakdown, month, category, onCategory }: { breakdown: FlowBreakdown; month: string; category: string | null; onCategory: (key: string | null) => void }) {
  const income = breakdown.kind === "income";
  const selected = category ? breakdown.categories.find((c) => c.key === category) : undefined;
  const shown = selected ?? { amount: breakdown.total, count: breakdown.count };
  const word = income ? "ingreso" : "gasto";
  const tone = income ? "text-emerald-700" : "text-rose-700";
  const Icon = income ? ArrowDownLeft : ArrowUpRight;
  return (
    <div className="border-b border-slate-100 px-5 py-4 sm:px-6" aria-live="polite">
      <div className="flex items-center gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${income ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
            {selected ? selected.name : income ? "Total de ingresos" : "Total de gastos"} · {monthLabel(month)}
          </p>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <strong className={`font-display text-2xl font-semibold tabular-nums ${tone}`}>{fmt(shown.amount)}</strong>
            <span className="text-sm text-slate-500">
              en {shown.count} {shown.count === 1 ? word : `${word}s`}
              {selected && breakdown.total > 0 ? ` · ${Math.round(selected.share * 100)} % de ${fmt(breakdown.total)}` : ""}
            </span>
          </p>
        </div>
      </div>
      {!selected && breakdown.others > 0 && (
        <p className="mt-2 text-xs text-slate-500">
          {income ? `Además entraron ${fmt(breakdown.others)} de interés del banco y abonos de préstamos.` : `Además salieron ${fmt(breakdown.others)} en préstamos a otros.`}
        </p>
      )}
      {breakdown.categories.length > 1 && (
        <div role="group" aria-label={`Categorías de ${income ? "ingresos" : "gastos"}`} className="-mx-5 mt-3 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            aria-pressed={!category}
            onClick={() => onCategory(null)}
            className={`min-h-11 shrink-0 rounded-full px-3.5 text-sm font-semibold transition sm:min-h-9 ${!category ? "bg-[#13251A] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
          >
            Todas
          </button>
          {breakdown.categories.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={category === c.key}
              onClick={() => onCategory(category === c.key ? null : c.key)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition sm:min-h-9 ${category === c.key ? "bg-[#13251A] text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
            >
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
              {c.name}
              <span className={`tabular-nums ${category === c.key ? "text-white/80" : "text-slate-500"}`}>{fmt(c.amount)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
