"use client";

import { useState } from "react";
import { HandCoins, Plus, Search } from "lucide-react";
import { fmt, formatDate } from "./format";
import { Badge, btnPrimary, btnSecondary, btnTiny, Empty, inputClass, Panel } from "./ui";
import type { Dashboard, PageActions, PersonalLoan } from "./types";

function LoanCard({ loan: l, actions }: { loan: PersonalLoan; actions: PageActions }) {
  const original = Number(l.original_amount);
  const outstanding = Number(l.outstanding_amount);
  const paid = original - outstanding;
  const percent = original > 0 ? Math.min(100, Math.max(0, (paid / original) * 100)) : 0;
  return (
    <li className="space-y-4 px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><HandCoins className="h-5 w-5" /></span>
          <div>
            <p className="text-base font-semibold text-slate-900">{l.borrower_name}</p>
            <p className="mt-0.5 text-sm text-slate-500">{l.description || "Préstamo personal"} · Entregado {formatDate(l.lent_on)}</p>
          </div>
        </div>
        <Badge tone={l.reminder_due ? "amber" : "slate"}>{l.reminder_due ? "Recordatorio pendiente" : "Sin recordatorio pendiente"}</Badge>
      </div>

      <div className="grid grid-cols-3 gap-3 text-sm">
        <div><p className="text-xs text-slate-500">Original</p><p className="mt-0.5 font-semibold tabular-nums text-slate-900">{fmt(original)}</p></div>
        <div><p className="text-xs text-slate-500">Abonado</p><p className="mt-0.5 font-semibold tabular-nums text-emerald-700">{fmt(paid)}</p></div>
        <div className="text-right"><p className="text-xs text-slate-500">Por recuperar</p><p className="mt-0.5 text-lg font-semibold tabular-nums text-violet-700">{fmt(outstanding)}</p></div>
      </div>

      <div role="progressbar" aria-label="Capital recuperado" aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-violet-100">
        <div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${percent}%` }} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">{l.reminder_on ? `Recordatorio desde ${formatDate(l.reminder_on)}` : "Recordatorios: días 10, 20 y último del mes"}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => actions.loanPayment(l)} className={`${btnTiny} bg-violet-600 text-white hover:bg-violet-700`}>Registrar abono</button>
          <button type="button" onClick={() => actions.postponeLoan(l)} className={`${btnTiny} text-slate-600 hover:bg-slate-100`}>Posponer</button>
        </div>
      </div>

      <details className="group rounded-2xl bg-slate-50 px-4 py-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-600">Historial de abonos ({l.payments.length})</summary>
        {l.payments.length ? (
          <ul className="mt-2 divide-y divide-slate-200/70">
            {l.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span className="text-slate-600">{formatDate(p.paid_on)}{p.notes ? ` · ${p.notes}` : ""}</span>
                <strong className="tabular-nums text-emerald-700">{fmt(p.amount)}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-500">Aún no se han registrado abonos.</p>
        )}
      </details>
    </li>
  );
}

export function ReceivablesPanel({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const [search, setSearch] = useState("");
  const total = data.loans.reduce((sum, l) => sum + Number(l.outstanding_amount), 0);
  const q = search.toLocaleLowerCase();
  const loans = data.loans.filter((l) => `${l.borrower_name} ${l.description || ""}`.toLocaleLowerCase().includes(q));

  return (
    <Panel
      title="Dinero por cobrar"
      description={data.loans.length ? `${fmt(total)} por recuperar · ${data.loans.length} ${data.loans.length === 1 ? "préstamo activo" : "préstamos activos"}` : "Capital entregado, abonos recibidos y saldo por recuperar."}
      flush
      action={<button type="button" onClick={actions.newLoan} className={btnPrimary}><Plus className="h-4 w-4" /> Registrar préstamo</button>}
    >
      {data.loans.length > 0 && (
        <div className="border-b border-slate-100 px-5 py-3 sm:px-6">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input aria-label="Buscar deudor o concepto" placeholder="Buscar persona o concepto" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} pl-10`} />
          </div>
        </div>
      )}
      {loans.length ? (
        <ul className="divide-y divide-slate-100">{loans.map((l) => <LoanCard key={l.id} loan={l} actions={actions} />)}</ul>
      ) : (
        <Empty icon={<HandCoins className="h-6 w-6" />} title={data.loans.length ? "Ningún préstamo coincide" : "No tienes préstamos activos"}
          text={data.loans.length ? undefined : "Cuando prestes dinero, registra el préstamo para seguir los abonos y recibir recordatorios de cobro."}
          action={data.loans.length ? undefined : <button type="button" onClick={actions.newLoan} className={btnSecondary}><Plus className="h-4 w-4" /> Registrar préstamo</button>} />
      )}
    </Panel>
  );
}
