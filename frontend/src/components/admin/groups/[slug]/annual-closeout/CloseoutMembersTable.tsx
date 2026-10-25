"use client";

import { Search, Users } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { money, paymentLabel } from './closeoutShared';
import type { CloseoutMember, Closeout } from './closeoutShared';

export function CloseoutMembersTable({
  configChanged,
  data,
  filtered,
  onOpenSuspensionDetails,
  previewDraft,
  search,
  setAmount,
  setError,
  setPayoutKey,
  setPayoutMember,
  setProofFile,
  setProofPreviewUrl,
  setReference,
  setSearch,
  year,
}: {
  configChanged: boolean | null;
  data: Closeout;
  filtered: CloseoutMember[];
  onOpenSuspensionDetails: ((memberId: string) => void) | undefined;
  previewDraft: (member: CloseoutMember) => Promise<void>;
  search: string;
  setAmount: Dispatch<SetStateAction<string>>;
  setError: Dispatch<SetStateAction<string>>;
  setPayoutKey: Dispatch<SetStateAction<string>>;
  setPayoutMember: Dispatch<SetStateAction<CloseoutMember | null>>;
  setProofFile: Dispatch<SetStateAction<File | null>>;
  setProofPreviewUrl: Dispatch<SetStateAction<string>>;
  setReference: Dispatch<SetStateAction<string>>;
  setSearch: Dispatch<SetStateAction<string>>;
  year: number;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-slate-950">
            Saldo por socio{" "}
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              {data.members.length}
            </span>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Cuotas + interés cobrado + agasajo autorizado − entregas
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-3 text-slate-400"
          />
          <input
            aria-label="Buscar socio"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar socio"
            className="min-h-10 w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm placeholder:text-slate-400 focus:outline-2 focus:outline-emerald-600"
          />
        </div>
      </div>
      {data.status === "draft" && (
        <div className="flex flex-col gap-1 border-b border-slate-100 bg-slate-50/60 px-5 py-3 text-xs leading-relaxed text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>
            Consulta el detalle y el mensaje previsto desde «Ver
            resumen».
          </span>
          <details className="sm:text-right">
            <summary className="cursor-pointer font-medium text-emerald-700 hover:text-emerald-900">
              ¿Qué interés se incluye?
            </summary>
            <p className="mt-2 max-w-xl text-left">
              El interés coincide con «Con lo cobrado» del reparto
              anual, incluidos sus ajustes. No incluye el interés
              pendiente de la proyección.
            </p>
          </details>
        </div>
      )}
      {data.members.some(
        (member) => member.outstandingDebt > 0.009,
      ) && (
        <p className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs font-semibold text-amber-950">
          Hay socios con deudas pendientes. Revísalas antes de entregar.
        </p>
      )}
      {data.members.some(
        (member) => (member.suspensionWithheld || 0) > 0,
      ) && (
        <p className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs font-semibold text-amber-950">
          La retención de interés a suspendidos se reparte entre activos
          elegibles. Cuotas y agasajo sin reducción.
        </p>
      )}
      <p className="border-b border-slate-100 px-5 py-2 text-[11px] text-slate-500 lg:hidden">
        Desliza la tabla para consultar los importes y las acciones →
      </p>
      <div className="overflow-x-auto soma-scrollbar">
        <table className="min-w-[950px] w-full text-left text-sm">
          <caption className="sr-only">
            Saldos y estado de devolución por socio del ciclo {year}
          </caption>
          <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="p-3 pl-5">Socio</th>
              <th className="p-3 text-right">Cuotas</th>
              <th className="p-3 text-right">Interés</th>
              <th className="p-3 text-right">Agasajo</th>
              <th className="p-3 text-right">Total</th>
              <th className="p-3 text-right">Entregado</th>
              <th className="p-3 text-right">Pendiente</th>
              <th className="p-3 pr-5 text-right">Estado / acción</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((member) => (
              <tr
                key={member.userId}
                className={`border-t border-slate-100 ${member.status === "suspended" ? "bg-rose-50/40 hover:bg-rose-50/70" : "hover:bg-slate-50/70"}`}
              >
                <td className="min-w-48 p-3 pl-5 font-semibold text-slate-900">
                  {member.fullName}
                  <span
                    className={`block text-[11px] ${member.status === "suspended" ? "font-bold text-rose-700" : "font-normal text-slate-500"}`}
                  >
                    {member.status === "suspended"
                      ? "Suspendido"
                      : member.status === "active"
                        ? "Activo"
                        : member.status}
                  </span>
                  {member.outstandingDebt > 0.009 && (
                    <span className="mt-1 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                      Deuda: {money(member.outstandingDebt)}
                    </span>
                  )}
                  {member.status === "suspended" &&
                    onOpenSuspensionDetails && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSuspensionDetails(member.userId)
                        }
                        className="mt-1 rounded-lg px-2 py-1 text-xs font-bold text-rose-800 underline underline-offset-2 hover:bg-rose-100"
                      >
                        Ver detalle de suspensión
                      </button>
                    )}
                </td>
                <td className="p-3 text-right tabular-nums">
                  {money(member.feeRefund)}
                </td>
                <td className="p-3 text-right tabular-nums">
                  {money(member.interestRefund)}
                  {member.status === "suspended" &&
                    member.suspensionWithheld !== undefined && (
                      <span className="mt-1 block font-sans text-[11px] font-semibold text-amber-800">
                        Retención aplicada · −
                        {money(member.suspensionWithheld)}
                      </span>
                    )}
                  {(member.suspensionRedistribution || 0) > 0 && (
                    <span className="mt-1 block font-sans text-[11px] font-semibold text-emerald-700">
                      +{money(member.suspensionRedistribution!)} de
                      suspendidos
                    </span>
                  )}
                </td>
                <td className="p-3 text-right tabular-nums">
                  {money(member.agasajoRefund)}
                </td>
                <td className="p-3 text-right font-semibold tabular-nums">
                  {money(member.entitlement)}
                </td>
                <td className="p-3 text-right tabular-nums">
                  {money(member.paid)}
                </td>
                <td className="p-3 text-right font-semibold tabular-nums text-slate-950">
                  {money(member.remaining)}
                </td>
                <td className="p-3 pr-5 text-right">
                  <span
                    className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${member.paymentStatus === "paid" ? "bg-emerald-50 text-emerald-700" : member.paymentStatus === "partial" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-500"}`}
                  >
                    {paymentLabel[member.paymentStatus]}
                  </span>
                  {data.status === "frozen" && member.remaining > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayoutMember(member);
                        setPayoutKey(crypto.randomUUID());
                        setAmount(member.remaining.toFixed(2));
                        setReference("");
                        setProofFile(null);
                        setProofPreviewUrl("");
                        setError("");
                      }}
                      className="mt-2 block w-full rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-700"
                    >
                      Preparar entrega
                    </button>
                  )}
                  {data.status === "draft" && member.remaining > 0 && (
                    <button
                      type="button"
                      disabled={!!configChanged}
                      onClick={() => void previewDraft(member)}
                      className="mt-2 block w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Ver resumen
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length === 0 && (
        <div className="flex flex-col items-center gap-2 p-8 text-center">
          <Users
            size={24}
            aria-hidden="true"
            className="text-slate-300"
          />
          <p className="text-sm font-medium text-slate-700">
            {data.members.length
              ? "No se encontraron socios"
              : "No hay socios en este cierre"}
          </p>
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Limpiar búsqueda
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-[11px] text-slate-500">
        <span>
          {filtered.length} de {data.members.length} socios
        </span>
        <span>
          {data.status === "draft"
            ? "Vista previa · los importes pueden cambiar hasta la aprobación"
            : "Importes fijados al aprobar el cierre"}
        </span>
      </div>
    </div>
  );
}
