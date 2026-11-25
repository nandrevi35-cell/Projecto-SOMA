"use client";

import { ArrowRight, Gift, LockKeyhole } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { money } from './closeoutShared';
import type { AgasajoMode, Closeout } from './closeoutShared';

export function CloseoutOverviewGrid({
  configChanged,
  data,
  freezeAllowed,
  mode,
  saveAgasajo,
  saving,
  selected,
  setConfirmFreeze,
  setMode,
  setSelected,
  year,
}: {
  configChanged: boolean | null;
  data: Closeout;
  freezeAllowed: boolean;
  mode: AgasajoMode;
  saveAgasajo: () => Promise<string | null>;
  saving: boolean;
  selected: string[];
  setConfirmFreeze: Dispatch<SetStateAction<boolean>>;
  setMode: Dispatch<SetStateAction<AgasajoMode>>;
  setSelected: Dispatch<SetStateAction<string[]>>;
  year: number;
}) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.6fr_1fr]">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
            <Gift size={18} aria-hidden="true" />
          </span>
          <div>
            <h3 className="font-semibold text-slate-950">
              Devolución de agasajo
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Define a quién se incorpora este aporte en el saldo del
              cierre.
            </p>
          </div>
        </div>
        <div
          className="mt-5 grid gap-2 sm:grid-cols-3"
          role="group"
          aria-label="Devolución de agasajo"
        >
          {(
            [
              ["none", "No devolver", "Excluir del saldo"],
              ["all", "Devolver a todos", "Incluir a todos los socios"],
              [
                "selected",
                "Elegir socios",
                "Seleccionar beneficiarios",
              ],
            ] as const
          ).map(([value, label, description]) => (
            <button
              key={value}
              type="button"
              disabled={data.status === "frozen"}
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
              className={`rounded-xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed ${mode === value ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600" : "border-slate-200 bg-white hover:border-slate-400 disabled:opacity-60"}`}
            >
              <span className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                {label}
                <span
                  className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${mode === value ? "border-emerald-600 bg-emerald-600" : "border-slate-300"}`}
                >
                  {mode === value && (
                    <span className="size-1.5 rounded-full bg-white" />
                  )}
                </span>
              </span>
              <span className="mt-1.5 block text-[11px] leading-relaxed text-slate-500">
                {description}
              </span>
            </button>
          ))}
        </div>
        {mode === "selected" && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="mb-2 text-xs font-bold text-slate-600">
              Marca a quienes se les devolvería el agasajo:
            </p>
            <div className="grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
              {data.members
                .filter((member) => member.agasajoEligible > 0)
                .map((member) => (
                  <label
                    key={member.userId}
                    className="flex items-center gap-2 rounded-md px-2 py-1 text-sm text-slate-800 hover:bg-emerald-50"
                  >
                    <input
                      type="checkbox"
                      disabled={data.status === "frozen"}
                      checked={selected.includes(member.userId)}
                      onChange={() =>
                        setSelected((current) =>
                          current.includes(member.userId)
                            ? current.filter(
                                (id) => id !== member.userId,
                              )
                            : [...current, member.userId],
                        )
                      }
                      className="accent-emerald-700"
                    />
                    <span className="truncate">{member.fullName}</span>
                    <span className="ml-auto font-mono text-xs text-slate-500">
                      {money(member.agasajoEligible)}
                    </span>
                  </label>
                ))}
            </div>
          </div>
        )}
        <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
          Guardar este criterio actualiza el reparto; no registra una salida de dinero.
        </p>
        {data.status === "draft" && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={
                saving ||
                !configChanged ||
                (mode === "selected" && selected.length === 0)
              }
              onClick={() => void saveAgasajo()}
              className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold sm:min-h-0 sm:text-xs text-white transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
            >
              {saving ? "Guardando…" : "Guardar criterio"}
            </button>
            <span
              className={`text-xs ${configChanged ? "font-medium text-amber-700" : "text-slate-500"}`}
            >
              {configChanged
                ? "Cambios pendientes de guardar"
                : "Criterio guardado"}
            </span>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span
            className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${data.status === "frozen" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}
          >
            <LockKeyhole size={18} aria-hidden="true" />
          </span>
          <div>
            <h3 className="font-semibold text-slate-950">
              {data.status === "frozen"
                ? data.totals.remaining <= 0.009
                  ? "Cierre liquidado"
                  : data.totals.paid > 0
                    ? "Entregas en curso"
                    : "Cierre aprobado"
                : "Aprobación del cierre"}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {data.status === "frozen"
                ? "Los importes están fijados. Cada entrega confirmada descuenta el efectivo disponible."
                : "Revisa el reparto y el agasajo. Al aprobar, se fijan los importes por socio; los cobros posteriores no cambian este cierre."}
            </p>
          </div>
        </div>
        {data.status === "draft" && (
          <>
            <div className="mt-4 rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
              {configChanged
                ? "Guarda el criterio de agasajo para continuar."
                : !freezeAllowed
                  ? `Disponible desde diciembre de ${year}. Puedes revisar los saldos mientras tanto.`
                  : "La vista previa está disponible para revisión. Aprobar no registra una salida de dinero."}
            </div>
            <button
              type="button"
              disabled={saving || !freezeAllowed || !!configChanged}
              onClick={() => setConfirmFreeze(true)}
              className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
            >
              Aprobar cierre <ArrowRight size={15} aria-hidden="true" />
            </button>
          </>
        )}
        {data.status === "frozen" && data.frozenAt && (
          <p className="mt-4 border-t border-slate-100 pt-4 text-xs text-slate-500">
            Aprobado el{" "}
            {new Date(data.frozenAt).toLocaleDateString("es-EC", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        )}
      </div>
    </div>
  );
}
