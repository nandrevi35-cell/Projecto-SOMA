"use client";

import { ArrowDownRight, AlertTriangle, CheckCircle2, Wallet } from 'lucide-react';
import { money } from './closeoutShared';
import type { Closeout } from './closeoutShared';

export function CloseoutSummaryPanel({
  cashCoverage,
  cashShortfall,
  data,
  paidProgress,
}: {
  cashCoverage: number;
  cashShortfall: number;
  data: Closeout;
  paidProgress: number;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="grid lg:grid-cols-[1.05fr_2fr]">
        <div className="relative overflow-hidden bg-emerald-950 p-6 text-white sm:p-7">
          <Wallet
            size={112}
            strokeWidth={1}
            aria-hidden="true"
            className="pointer-events-none absolute -right-5 -top-4 rotate-12 text-emerald-800/40"
          />
          <p className="relative text-xs font-semibold uppercase tracking-widest text-emerald-200">
            Saldo pendiente de entrega
          </p>
          <p className="relative mt-3 text-4xl font-semibold tracking-tight tabular-nums sm:text-[2.75rem]">
            {money(data.totals.remaining)}
          </p>
          <div className="relative mt-6">
            <div className="mb-2 flex justify-between gap-3 text-xs text-emerald-100">
              <span>{money(data.totals.paid)} entregados</span>
              <span>{Math.round(paidProgress)}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Progreso de entregas"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(paidProgress)}
              className="h-1.5 overflow-hidden rounded-full bg-emerald-800"
            >
              <div
                className="h-full rounded-full bg-emerald-400 transition-[width]"
                style={{ width: `${paidProgress}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-emerald-200/80">
              Total por devolver: {money(data.totals.entitlement)}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {[
            {
              label: "Entradas registradas",
              value: data.collectedAllTime,
              icon: ArrowDownRight,
              detail: "Ingresos acumulados",
              tone: "bg-slate-100 text-slate-600",
            },
            {
              label: "Ya entregado",
              value: data.totals.paid,
              icon: CheckCircle2,
              detail: "Devoluciones registradas",
              tone: "bg-emerald-50 text-emerald-700",
            },
            {
              label: "Efectivo disponible",
              value: data.cashAvailable,
              icon: Wallet,
              detail: "Saldo actual de caja",
              tone: "bg-slate-100 text-slate-600",
            },
          ].map(({ label, value, icon: Icon, detail, tone }) => (
            <div
              key={label}
              className="flex items-center gap-4 p-5 sm:block sm:p-6"
            >
              <span
                className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${tone}`}
              >
                <Icon size={19} aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-medium text-slate-500 sm:mt-5">
                  {label}
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">
                  {money(value)}
                </p>
                <p className="mt-1 text-xs text-slate-400">{detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div
        className={`flex flex-col gap-4 border-t px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 ${cashShortfall > 0.009 ? "border-amber-100 bg-amber-50/60" : "border-emerald-100 bg-emerald-50/50"}`}
      >
        <div className="flex items-start gap-3">
          {cashShortfall > 0.009 ? (
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              size={18}
              className="mt-0.5 shrink-0 text-emerald-600"
              aria-hidden="true"
            />
          )}
          <div>
            <p
              className={`text-sm font-semibold ${cashShortfall > 0.009 ? "text-amber-950" : "text-emerald-950"}`}
            >
              {cashShortfall > 0.009 ? (
                <>
                  Faltan {money(cashShortfall)} para cubrir las entregas
                </>
              ) : (
                "Efectivo suficiente para cubrir las entregas"
              )}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              {data.status === "draft"
                ? "Cobertura calculada con los saldos de la vista previa."
                : "Cobertura del saldo pendiente con el efectivo actual."}
            </p>
          </div>
        </div>
        <div className="w-full shrink-0 sm:w-44">
          <div className="mb-1.5 flex justify-between text-xs font-medium text-slate-600">
            <span>Cobertura de efectivo</span>
            <span>{Math.floor(cashCoverage)}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Cobertura de efectivo"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(cashCoverage)}
            className="h-1.5 overflow-hidden rounded-full bg-slate-200"
          >
            <div
              className={`h-full rounded-full ${cashShortfall > 0.009 ? "bg-amber-500" : "bg-emerald-500"}`}
              style={{ width: `${cashCoverage}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
