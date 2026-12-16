"use client";

import { useMemo } from "react";
import { ArrowDownLeft, Landmark, PiggyBank } from "lucide-react";
import { BalanceChart } from "./BalanceChart";
import { ecuadorToday, fmt, formatDayShort, monthLabel } from "./format";
import { somaFineConcept, somaFundMonths, somaFundSeries, somaFundTotals } from "./somaFund";
import { Empty } from "./ui";
import type { Dashboard } from "./types";

/**
 * Fondos de SOMA (docs/multas-al-fondo-soma.md): las multas de los grupos vinculados que pasaron
 * al Fondo SOMA, como un estado de cuenta propio. No son dinero personal: no tocan «Movimientos»
 * ni el saldo propio, solo se suman al total bajo gestión.
 */
export function SomaFundPanel({ data }: { data: Dashboard }) {
  const movements = useMemo(() => data.soma_fund_movements ?? [], [data.soma_fund_movements]);
  const totals = useMemo(() => somaFundTotals(movements), [movements]);
  const series = useMemo(() => somaFundSeries(movements), [movements]);
  const months = useMemo(() => somaFundMonths(movements), [movements]);
  const top = totals.byConcept[0]?.amount ?? 0;

  if (!movements.length) {
    return (
      <section className="rounded-3xl bg-white p-6 ring-1 ring-slate-900/[0.06]">
        <Empty icon={<Landmark className="h-6 w-6" />} title="Todavía no hay Fondos de SOMA"
          text="Cuando un grupo vinculado tenga encendida «Multas al Fondo SOMA» (Configuración → Multas), sus multas aparecerán aquí." />
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-3xl bg-[#1E4D2B] p-5 text-[#F6F5F0] shadow-lg shadow-[#13251A]/20 sm:p-7">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-[#C9A24A]/15 blur-3xl" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C9A24A]">Fondos de SOMA</p>
          <p className="mt-2 font-display text-4xl font-semibold tabular-nums tracking-tight sm:text-5xl">{fmt(totals.total)}</p>
          <p className="mt-1 text-sm text-white/65">
            {totals.count} {totals.count === 1 ? "multa cobrada" : "multas cobradas"} en los grupos que administras. Es dinero de SOMA, aparte de tu dinero propio.
          </p>
          {series.length > 1 && (
            <div className="mt-5">
              <BalanceChart points={series} until={ecuadorToday()} height={150} theme="dark"
                ariaLabel={`Fondos de SOMA: subió de ${fmt(0)} a ${fmt(totals.total)} con ${totals.count} multas.`} />
            </div>
          )}
          {totals.byGroup.length > 1 && (
            <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-3 [&>*]:min-w-[8.5rem] [&>*]:flex-1">
              {totals.byGroup.map((g) => (
                <div key={g.label}>
                  <dt className="text-xs text-white/65">{g.label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{fmt(g.amount)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>

      <section className="rounded-3xl bg-white p-5 ring-1 ring-slate-900/[0.06] sm:p-6">
        <h3 className="text-sm font-semibold text-slate-900">¿De dónde vino?</h3>
        <ul className="mt-3 space-y-3">
          {totals.byConcept.map((c) => (
            <li key={c.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium text-slate-700">{c.label}</span>
                <strong className="tabular-nums text-slate-900">{fmt(c.amount)}</strong>
              </div>
              <div className="mt-1.5 h-2.5 rounded-full bg-slate-100">
                <div className="h-2.5 rounded-full bg-[#C9A24A]" style={{ width: `${top > 0 ? Math.max(2, (c.amount / top) * 100) : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
        {totals.withSavings > 0 && (
          <p className="mt-4 flex items-start gap-2 rounded-2xl bg-[#EEF4EF] px-3.5 py-2.5 text-sm text-[#1E4D2B]">
            <PiggyBank className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span><strong className="tabular-nums">{fmt(totals.withSavings)}</strong> se pagaron con el ahorro del socio, sin dinero nuevo.</span>
          </p>
        )}
      </section>

      <section className="min-w-0 overflow-hidden rounded-3xl bg-white ring-1 ring-slate-900/[0.06]">
        <h3 className="px-5 pt-5 text-sm font-semibold text-slate-900 sm:px-6">Estado de cuenta</h3>
        {months.map((month) => (
          <div key={month.month} className="mt-3">
            <div className="flex items-baseline justify-between gap-3 bg-slate-50 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 sm:px-6">
              <span className="capitalize">{monthLabel(month.month)}</span>
              <span className="tabular-nums text-emerald-700">+{fmt(month.total)}</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {month.rows.map((row) => (
                <li key={row.id} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E4D2B]/10 text-[#1E4D2B]"><ArrowDownLeft className="h-4 w-4" aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">{row.memberName ?? "Socio"}</p>
                    <p className="text-xs text-slate-500">
                      {somaFineConcept(row)} · {row.groupName} · {formatDayShort(row.day)}{row.via === "savings" ? " · con su ahorro" : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-emerald-700">+{fmt(row.amount)}</p>
                    <p className="text-xs tabular-nums text-slate-400">{fmt(row.balanceAfter)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
