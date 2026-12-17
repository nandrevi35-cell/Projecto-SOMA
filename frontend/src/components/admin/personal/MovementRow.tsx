"use client";

import { ReactNode } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Banknote, HandCoins, ReceiptText, Sprout } from "lucide-react";
import { daysLabel, fmt, fmtBalance, formatDayShort } from "./format";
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
  // Retirar o depositar efectivo (docs/efectivo.md): sale de una cuenta y entra a la otra.
  if (t.transfer_id) return { tone: "slate", icon: <ArrowLeftRight className={icon} />, label: t.account === "cash" ? (t.kind === "income" ? "Entró al efectivo" : "Salió del efectivo") : (t.kind === "income" ? "Entró al banco" : "Salió del banco"), signedKind: t.kind };
  if (t.loan_id) return { tone: "violet", icon: <HandCoins className={icon} />, label: "Préstamo entregado", signedKind: "expense" };
  if (t.repayment_loan_id) return { tone: "violet", icon: <HandCoins className={icon} />, label: "Abono recibido", signedKind: "income" };
  if (t.obligation_id) return { tone: "amber", icon: <ReceiptText className={icon} />, label: "Pago confirmado", signedKind: "expense" };
  if (t.kind === "income") return { tone: "emerald", icon: <ArrowDownLeft className={icon} />, label: "Ingreso", signedKind: "income" };
  return { tone: "rose", icon: <ArrowUpRight className={icon} />, label: "Gasto", signedKind: "expense" };
}

/**
 * Una fila del estado de cuenta. Con `showBalance` muestra, bajo el monto, el saldo que quedó
 * después del movimiento (como la app del banco). El interés diario va en una fila delgada: es
 * real y mueve el saldo, pero no debe tapar los movimientos propios.
 */
export function MovementRow({ transaction: t, compact = false, showBalance = false }: { transaction: Transaction; compact?: boolean; showBalance?: boolean }) {
  const meta = movementMeta(t);
  const tone = TONES[meta.tone];
  const income = meta.signedKind === "income";
  const balance = showBalance && t.balance_after != null ? fmtBalance(t.balance_after) : null;
  // El pago de un pendiente ya dice "Pago confirmado" en su etiqueta: repetirlo en la nota es ruido.
  const note = t.obligation_id && /^Pago confirmado/.test(t.notes ?? "") ? undefined : t.notes;

  if (showBalance && t.interest_accrual_id) {
    return (
      <li className="flex min-w-0 items-center gap-3 px-5 py-2 sm:px-6">
        <span className="flex h-6 w-9 shrink-0 items-center justify-center text-teal-600"><Sprout className="h-3.5 w-3.5" /></span>
        <p className="min-w-0 flex-1 truncate text-xs text-slate-500">
          {t.description}{t.interest_days && t.interest_days > 1 ? ` · cubre ${daysLabel(t.interest_days)}` : ""}
        </p>
        <div className="shrink-0 text-right">
          <p className="text-xs font-semibold tabular-nums text-teal-700">+{fmt(t.amount)}</p>
          {balance && <p className="text-[12px] tabular-nums text-slate-400">{balance}</p>}
        </div>
      </li>
    );
  }

  return (
    <li className={`flex min-w-0 items-center gap-3 ${compact ? "py-3" : "px-5 py-3.5 sm:px-6"}`}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone.soft} ${tone.text}`}>{meta.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900">{t.description}</p>
        <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          {!showBalance && <span>{formatDayShort(t.occurred_on)}</span>}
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
          {t.account === "cash" && !t.transfer_id && <Badge tone="amber"><Banknote aria-hidden className="mr-0.5 inline h-3 w-3" />Efectivo</Badge>}
          {!compact && note && <span className="min-w-0 max-w-full truncate text-slate-400">· {note}</span>}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={`text-sm font-semibold tabular-nums ${income ? "text-emerald-700" : "text-rose-700"}`}>
          {income ? "+" : "−"}
          {fmt(t.amount)}
        </p>
        {balance && <p className="mt-0.5 text-xs tabular-nums text-slate-500">Saldo {balance}</p>}
      </div>
    </li>
  );
}
