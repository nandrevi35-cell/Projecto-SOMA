"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { monthLabel, shiftMonthKey } from "./format";

export function MonthNav({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  return (
    <div className="inline-flex items-center rounded-xl bg-white p-1 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
      <button type="button" aria-label="Mes anterior" onClick={() => onChange(shiftMonthKey(month, -1))} className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 sm:h-9 sm:w-9 hover:bg-slate-100 hover:text-slate-800">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="min-w-32 px-1 text-center text-sm font-semibold text-slate-800" aria-live="polite">{monthLabel(month)}</span>
      <button type="button" aria-label="Mes siguiente" onClick={() => onChange(shiftMonthKey(month, 1))} className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 sm:h-9 sm:w-9 hover:bg-slate-100 hover:text-slate-800">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
