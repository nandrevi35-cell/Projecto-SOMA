"use client";

import { ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, HandCoins, ReceiptText, Sprout } from "lucide-react";
import { daysLabel, fmt, formatDayShort } from "./format";
import { Badge, TONES, Tone } from "./ui";
import type { Transaction } from "./types";

export interface MovementMeta {
  tone: Tone;
  icon: ReactNode;
  label: string;
  signedKind: "income" | "expense";
}

/** Cada tipo de movimiento tiene su identidad: así se distingue de un vistazo qué es el dinero. */
export function movementMeta(t: Transaction): MovementMeta {
  const icon = "h-4 w-4";
  if (t.interest_accrual_id) {
    return { tone: "teal", icon: <Sprout className={icon} />, label: t.interest_days ? `Interés · ${daysLabel(t.interest_days)}` : "Interés", signedKind: "income" };
  }
  if (t.loan_id) return { tone: "violet", icon: <HandCoins className={icon} />, label: "Préstamo entregado", signedKind: "expense" };
  if (t.repayment_loan_id) return { tone: "violet", icon: <HandCoins className={icon} />, label: "Abono recibido", signedKind: "income" };
  if (t.obligation_id) return { tone: "amber", icon: <ReceiptText className={icon} />, label: "Pago confirmado", signedKind: "expense" };
  if (t.kind === "income") return { tone: "emerald", icon: <ArrowDownLeft className={icon} />, label: "Ingreso", signedKind: "income" };
  return { tone: "rose", icon: <ArrowUpRight className={icon} />, label: "Gasto", signedKind: "expense" };
}

export function MovementRow({ transaction: t, compact = false }: { transaction: Transaction; compact?: boolean }) {
  const meta = movementMeta(t);
  const tone = TONES[meta.tone];
  const income = meta.signedKind === "income";
  // El pago de un pendiente ya dice "Pago confirmado" en su etiqueta: repetirlo en la nota es ruido.
  const note = t.obligation_id && /^Pago confirmado/.test(t.notes ?? "") ? undefined : t.notes;
  return (
    <li className={`flex items-center gap-3 ${compact ? "py-3" : "px-5 py-3.5 sm:px-6"}`}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone.soft} ${tone.text}`}>{meta.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900">{t.description}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          <span>{formatDayShort(t.occurred_on)}</span>
          {t.interest_accrual_id ? (
            <Badge tone="teal">{meta.label}</Badge>
          ) : t.category_name ? (
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: t.category_color || "#94a3b8" }} />
              {t.category_name}
            </span>
          ) : (
            <span>{meta.label}</span>
          )}
          {!compact && note && <span className="truncate text-slate-400">· {note}</span>}
        </p>
      </div>
      <p className={`shrink-0 text-sm font-semibold tabular-nums ${income ? "text-emerald-700" : "text-slate-900"}`}>
        {income ? "+" : "−"}
        {fmt(t.amount)}
      </p>
    </li>
  );
}
