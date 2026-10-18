"use client";

import { useState } from "react";
import { CalendarClock, Check, Clock, Plus, Receipt, Trash2 } from "lucide-react";
import { dayDiff, ecuadorToday, FREQUENCY_LABEL, fmt, formatDayShort } from "./format";
import { MovementRow } from "./MovementRow";
import { Badge, btnPrimary, btnTiny, Empty, Panel, Segmented, Tone } from "./ui";
import type { Dashboard, Obligation, PageActions } from "./types";

function dueState(dueOn: string, today: string): { tone: Tone; label: string } {
  const diff = dayDiff(today, dueOn.slice(0, 10));
  if (diff < 0) return { tone: "rose", label: `Vencido hace ${-diff} ${-diff === 1 ? "día" : "días"}` };
  if (diff === 0) return { tone: "amber", label: "Vence hoy" };
  if (diff === 1) return { tone: "amber", label: "Vence mañana" };
  return { tone: "slate", label: `En ${diff} días` };
}

function ObligationRow({ obligation: o, actions, today }: { obligation: Obligation; actions: PageActions; today: string }) {
  const state = dueState(o.due_on, today);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><Receipt className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="truncate font-semibold text-slate-900">{o.description}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          <span className="capitalize">{formatDayShort(o.due_on)}</span>
          <span>·</span>
          <span>{FREQUENCY_LABEL[o.frequency] ?? o.frequency}</span>
          <Badge tone={state.tone}>{state.label}</Badge>
        </p>
      </div>
      <p className="text-lg font-semibold tabular-nums text-slate-900">{fmt(o.amount)}</p>
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => actions.confirmObligation(o)} className={`${btnTiny} bg-emerald-600 text-white hover:bg-emerald-700`}>
          <Check className="h-3.5 w-3.5" /> Confirmar pago
        </button>
        <button type="button" onClick={() => actions.postponeObligation(o)} className={`${btnTiny} text-slate-600 hover:bg-slate-100`}>
          <Clock className="h-3.5 w-3.5" /> Posponer
        </button>
        <button type="button" aria-label={`Eliminar pendiente ${o.description}`} onClick={() => actions.deleteObligation(o)} className={`${btnTiny} text-slate-400 hover:bg-rose-50 hover:text-rose-600`}>
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}

export function PayablesPanel({ data, actions }: { data: Dashboard; actions: PageActions }) {
  const [filter, setFilter] = useState<"pending" | "paid">("pending");
  const today = ecuadorToday();
  const pending = data.obligations.filter((o) => o.kind === "expense").sort((a, b) => a.due_on.localeCompare(b.due_on));
  const paid = data.transactions.filter((t) => t.obligation_id);
  const total = pending.reduce((sum, o) => sum + Number(o.amount), 0);

  return (
    <Panel
      title="Pagos por realizar"
      description={pending.length ? `${pending.length} ${pending.length === 1 ? "pendiente" : "pendientes"} · ${fmt(total)} por pagar` : "Nada pendiente por pagar."}
      flush
      action={
        <>
          <Segmented label="Estado de los pagos" value={filter} onChange={setFilter} options={[{ value: "pending", label: "Pendientes" }, { value: "paid", label: "Confirmados" }]} />
          <button type="button" onClick={actions.newObligation} className={btnPrimary}><Plus className="h-4 w-4" /> Nuevo pago</button>
        </>
      }
    >
      {filter === "pending" ? (
        pending.length ? (
          <ul className="divide-y divide-slate-100">
            {pending.map((o) => <ObligationRow key={o.id} obligation={o} actions={actions} today={today} />)}
          </ul>
        ) : (
          <Empty icon={<CalendarClock className="h-6 w-6" />} title="No tienes pagos pendientes" text="Agrega un pago único o recurrente (arriendo, plan de celular, cuotas) y SOMA te lo recordará." action={<button type="button" onClick={actions.newObligation} className={btnPrimary}><Plus className="h-4 w-4" /> Nuevo pago</button>} />
        )
      ) : paid.length ? (
        <ul className="divide-y divide-slate-100">{paid.map((t) => <MovementRow key={t.id} transaction={t} />)}</ul>
      ) : (
        <Empty icon={<Check className="h-6 w-6" />} title="Sin pagos confirmados este mes" text="Los pagos que confirmes aparecerán aquí." />
      )}
    </Panel>
  );
}
