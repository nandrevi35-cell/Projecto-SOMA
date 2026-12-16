"use client";

import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Briefcase, Gift, HandCoins, Landmark, Plus, Undo2 } from "lucide-react";
import { fmt, fmtBalance } from "./format";
import type { GroupAccountRow } from "./account";
import type { GroupCashKind } from "./types";

const KIND_ICON: Record<GroupCashKind, { icon: typeof Plus; box: string }> = {
  payment: { icon: ArrowDownLeft, box: "bg-emerald-50 text-emerald-700" },
  loan: { icon: HandCoins, box: "bg-sky-50 text-sky-700" },
  movement_in: { icon: Plus, box: "bg-teal-50 text-teal-700" },
  movement_out: { icon: ArrowUpRight, box: "bg-rose-50 text-rose-700" },
  movement_recovery: { icon: Undo2, box: "bg-emerald-50 text-emerald-700" },
  closeout_payout: { icon: Gift, box: "bg-amber-50 text-amber-800" },
  closeout_reversal: { icon: Undo2, box: "bg-amber-50 text-amber-800" },
  admin_fee_payout: { icon: Briefcase, box: "bg-cyan-50 text-cyan-800" },
  admin_fee_reversal: { icon: Undo2, box: "bg-cyan-50 text-cyan-800" },
  soma_fines: { icon: ArrowLeftRight, box: "bg-[#1E4D2B]/10 text-[#1E4D2B]" },
};

/** Etiqueta del grupo: dice de qué caja es el dinero. */
function GroupChip({ name }: { name: string }) {
  return <span className="inline-flex max-w-full items-center rounded-full bg-[#C9A24A]/15 px-2 py-0.5 text-xs font-semibold text-[#7A5E1F]">{name}</span>;
}

/** La multa que vino en el pago: sale de la caja del grupo al Fondo SOMA, sin cambiar el saldo de la cuenta. */
function FineLine({ fine }: { fine: GroupAccountRow }) {
  return (
    <div className="ml-[18px] mt-2 flex min-w-0 items-center gap-3 border-l-2 border-[#C9A24A]/60 py-1 pl-[26px]">
      <Landmark aria-hidden className="h-3.5 w-3.5 shrink-0 text-[#1E4D2B]" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-[#1E4D2B]">De este pago, {fmt(Math.abs(fine.amount))} de multa → Fondos de SOMA</p>
        {fine.detail && <p className="text-xs text-slate-500">{fine.detail}</p>}
      </div>
      <p className="shrink-0 text-right text-xs tabular-nums text-slate-500">Saldo {fmtBalance(fine.balanceAfter)}</p>
    </div>
  );
}

/**
 * Movimiento de la caja de un grupo vinculado en el estado de cuenta de la cuenta: el pago de un
 * socio, un préstamo, una salida… con el saldo de la cuenta que dejó y, debajo, su multa al Fondo
 * SOMA. Una multa pagada con ahorro (sin pago) va sola, como traspaso.
 */
export function GroupMovementRow({ row, attached }: { row: GroupAccountRow; attached: GroupAccountRow[] }) {
  const style = KIND_ICON[row.kind] ?? KIND_ICON.payment;
  const Icon = style.icon;
  const inflow = row.amount >= 0;
  return (
    <li className="px-5 py-3.5 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${style.box}`}><Icon className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold text-slate-900">{row.title}</p>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <GroupChip name={row.groupName} />
            {row.transfer ? <span>Traspaso de la caja al Fondo SOMA</span> : row.detail && <span className="line-clamp-2">{row.detail}</span>}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {row.transfer ? (
            <p className="text-sm font-semibold tabular-nums text-[#1E4D2B]">{fmt(Math.abs(row.amount))}</p>
          ) : (
            <p className={`text-sm font-semibold tabular-nums ${inflow ? "text-emerald-700" : "text-rose-700"}`}>{inflow ? "+" : "−"}{fmt(Math.abs(row.amount))}</p>
          )}
          <p className="mt-0.5 text-xs tabular-nums text-slate-500">Saldo {fmtBalance(row.balanceAfter)}</p>
        </div>
      </div>
      {attached.map((fine) => <FineLine key={fine.id} fine={fine} />)}
    </li>
  );
}
