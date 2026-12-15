"use client";

import type { Dispatch, SetStateAction } from 'react';
import { money } from './closeoutShared';
import type { Payout } from './closeoutShared';

export function ReversePayoutModal({
  cashRestored,
  error,
  reversalReason,
  reverse,
  reversing,
  saving,
  setCashRestored,
  setReversalReason,
  setReversing,
}: {
  cashRestored: boolean;
  error: string;
  reversalReason: string;
  reverse: () => Promise<void>;
  reversing: Payout;
  saving: boolean;
  setCashRestored: Dispatch<SetStateAction<boolean>>;
  setReversalReason: Dispatch<SetStateAction<string>>;
  setReversing: Dispatch<SetStateAction<Payout | null>>;
}) {
  return (
    <div
      className="soma-sheet fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reverse-title"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void reverse();
        }}
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div>
          <h3 id="reverse-title" className="text-xl font-black">
            {reversing.method === "fund" ? "Revertir descuento del fondo" : "Revertir entrega"}
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            {reversing.fullName} · {money(reversing.amount)}. El registro
            permanecerá en el historial.
          </p>
        </div>
        <label className="block text-sm font-bold">
          Motivo
          <input
            required
            value={reversalReason}
            onChange={(event) => setReversalReason(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-xs font-semibold text-rose-900">
          <input
            type="checkbox"
            required
            checked={cashRestored}
            onChange={(event) => setCashRestored(event.target.checked)}
            className="mt-0.5 accent-rose-700"
          />
          <span>
            {reversing.method === "fund"
              ? `Confirmo revertirlo: los valores pagados${reversing.beneficiaryName ? ` de ${reversing.beneficiaryName}` : ""} vuelven a quedar pendientes y el dinero vuelve a su fondo. La caja no cambia.`
              : "Confirmo que esta entrega no ocurrió o que el dinero regresó al grupo. La reversión restaurará ese importe en caja."}
          </span>
        </label>
        {error && (
          <p role="alert" className="text-xs font-bold text-rose-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setReversing(null)}
            className="rounded-lg px-4 py-2 text-sm font-bold text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            Confirmar reversión
          </button>
        </div>
      </form>
    </div>
  );
}
