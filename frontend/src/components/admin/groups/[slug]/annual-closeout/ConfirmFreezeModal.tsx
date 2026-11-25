"use client";

import type { Dispatch, SetStateAction } from 'react';
import { money } from './closeoutShared';
import type { AgasajoMode, Closeout } from './closeoutShared';

export function ConfirmFreezeModal({
  data,
  error,
  freeze,
  mode,
  saving,
  selected,
  setConfirmFreeze,
  year,
}: {
  data: Closeout;
  error: string;
  freeze: () => Promise<string | null>;
  mode: AgasajoMode;
  saving: boolean;
  selected: string[];
  setConfirmFreeze: Dispatch<SetStateAction<boolean>>;
  year: number;
}) {
  return (
    <div
      className="soma-sheet fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="freeze-title"
    >
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
        <h3 id="freeze-title" className="text-xl font-black">
          Aprobar cierre de {year}
        </h3>
        <p className="text-sm text-slate-700">
          Se fijarán los saldos de {data.members.length} socios por un total
          de <strong>{money(data.totals.entitlement)}</strong>. Agasajo:{" "}
          <strong>
            {mode === "all"
              ? "todos"
              : mode === "selected"
                ? `${selected.length} socios`
                : "sin devolución"}
          </strong>
          . Después no podrás cambiar el criterio de este cierre.
        </p>
        <p className="rounded-lg bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          Aprobar todavía no entrega dinero ni modifica la caja.
        </p>
        {error && (
          <p role="alert" className="text-xs font-bold text-rose-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmFreeze(false)}
            className="rounded-lg px-4 py-2 text-sm font-bold text-slate-700"
          >
            Volver
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              if (await freeze()) setConfirmFreeze(false);
            }}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            Confirmar aprobación
          </button>
        </div>
      </div>
    </div>
  );
}
