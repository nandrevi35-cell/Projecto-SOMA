"use client";

import { useMemo, useState } from 'react';
import { Search, Send, Wallet } from 'lucide-react';
import { fundRows, fundTotals, type FundRow } from '@/lib/closeoutFund';
import { money } from './closeoutShared';
import type { Closeout, CloseoutMember } from './closeoutShared';

/**
 * «Fondo de cada socio» (docs/fondo-del-cierre.md): con el cierre aprobado, lo que le toca a cada
 * socio es su fondo. La barra muestra qué parte se descontó para pagar valores pendientes, qué
 * parte ya se entregó y cuánto sigue en el fondo. «Descontar» paga valores con él; «Ya le
 * transferí» entrega el resto y manda el mensaje del cierre.
 */
export function CloseoutFundsPanel({ data, saving, onDebit, onTransfer }: {
  data: Closeout;
  saving: boolean;
  onDebit: (member: CloseoutMember) => void;
  onTransfer: (member: CloseoutMember) => void;
}) {
  const [search, setSearch] = useState('');
  const rows = useMemo(() => fundRows(data.members), [data.members]);
  const totals = useMemo(() => fundTotals(rows), [rows]);
  const visible = rows.filter((row) => row.state !== 'empty' && row.fullName.toLowerCase().includes(search.trim().toLowerCase()));
  const byId = new Map(data.members.map((member) => [member.userId, member]));

  return (
    <section aria-labelledby="fund-title" className="overflow-hidden rounded-[26px] bg-white shadow-[0_1px_2px_rgba(19,37,26,0.06),0_12px_32px_-16px_rgba(19,37,26,0.25)]">
      <header className="relative overflow-hidden bg-[#1E4D2B] px-5 py-5 text-[#F6F5F0] sm:px-6">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-20 [background-image:radial-gradient(#C9A24A_1px,transparent_1px)] [background-size:14px_14px]" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-[#C9A24A]"><Wallet className="h-4 w-4" aria-hidden="true" /> Fondo de cada socio</p>
            <h3 id="fund-title" className="mt-1 font-display text-3xl font-extrabold tabular-nums">{money(totals.balance)}</h3>
            <p className="text-sm text-[#DCE6DE]">siguen en los fondos · {totals.pendingMembers} {totals.pendingMembers === 1 ? 'socio' : 'socios'} por transferir</p>
          </div>
          <dl className="grid grid-cols-3 gap-3 text-right text-sm">
            <div><dt className="text-xs text-[#DCE6DE]">Le toca al grupo</dt><dd className="font-bold tabular-nums">{money(totals.entitlement)}</dd></div>
            <div><dt className="text-xs text-[#F1D9A0]">Descontado</dt><dd className="font-bold tabular-nums">{money(totals.debited)}</dd></div>
            <div><dt className="text-xs text-[#BFE3C9]">Transferido</dt><dd className="font-bold tabular-nums">{money(totals.delivered)}</dd></div>
          </dl>
        </div>
      </header>

      <div className="space-y-3 p-4 sm:p-5">
        <p className="text-sm text-slate-600">
          Descuenta de su fondo los valores que todavía debe (préstamo, gestión, multas), suyos o de otra persona del grupo.
          Cuando le transfieras el resto, toca <b>Ya le transferí</b>: ahí le llega el mensaje del cierre, con lo descontado.
        </p>
        <Legend />
        <label className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-slate-500">
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <input aria-label="Buscar socio" placeholder="Buscar socio" value={search} onChange={(event) => setSearch(event.target.value)} className="min-w-0 flex-1 bg-transparent py-2 text-base text-slate-900 outline-none sm:text-sm" />
        </label>
        <ul className="divide-y divide-slate-100">
          {visible.map((row) => {
            const member = byId.get(row.userId)!;
            return <FundRowItem key={row.userId} row={row} saving={saving} onDebit={() => onDebit(member)} onTransfer={() => onTransfer(member)} />;
          })}
          {visible.length === 0 && <li className="py-6 text-center text-sm text-slate-500">No hay socios para mostrar.</li>}
        </ul>
      </div>
    </section>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-hidden="true">
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#C9A24A]" /> Descontado</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#2E7D4F]" /> Transferido</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-[#2E7D4F]/40 bg-[#E4F1E8]" /> En su fondo</span>
    </div>
  );
}

function FundRowItem({ row, saving, onDebit, onTransfer }: { row: FundRow; saving: boolean; onDebit: () => void; onTransfer: () => void }) {
  const done = row.state === 'done';
  return (
    <li className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center">
      <div className="min-w-0 lg:w-72">
        <p className="font-bold leading-snug text-slate-900">{row.fullName}</p>
        <p className="text-xs text-slate-500">
          Le toca {money(row.entitlement)}
          {row.outstandingDebt > 0.009 && <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">Debe {money(row.outstandingDebt)}</span>}
        </p>
      </div>
      <div className="flex-1">
        <div className="flex h-3 overflow-hidden rounded-full bg-[#E4F1E8]" role="img"
          aria-label={`Descontado ${money(row.debited)}, transferido ${money(row.delivered)}, en su fondo ${money(row.balance)}`}>
          {row.bar.debited > 0 && <span className="grow-in h-full bg-[#C9A24A]" style={{ width: `${row.bar.debited}%` }} />}
          {row.bar.delivered > 0 && <span className="grow-in h-full bg-[#2E7D4F]" style={{ width: `${row.bar.delivered}%` }} />}
        </div>
        <p className="mt-1 flex flex-wrap gap-x-3 text-xs tabular-nums text-slate-600">
          {row.debited > 0 && <span>Descontado {money(row.debited)}</span>}
          {row.delivered > 0 && <span>Transferido {money(row.delivered)}</span>}
        </p>
      </div>
      <div className="flex items-center justify-between gap-3 lg:w-80 lg:justify-end">
        <div className="text-right">
          <p className="text-xs text-slate-500">{done ? 'Fondo' : 'En su fondo'}</p>
          <p className={`font-display text-xl font-extrabold tabular-nums ${done ? 'text-slate-400' : 'text-[#1E4D2B]'}`}>{money(row.balance)}</p>
        </div>
        {done ? (
          <span className="rounded-full bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800">Entregado ✓</span>
        ) : (
          <div className="flex gap-2">
            <button type="button" disabled={saving} onClick={onDebit} className="press min-h-11 rounded-xl bg-[#FBF7EC] px-3 text-sm font-bold text-[#7A5B12] ring-1 ring-[#C9A24A]/50 disabled:opacity-50">Descontar</button>
            <button type="button" disabled={saving} onClick={onTransfer} className="press flex min-h-11 items-center gap-1.5 rounded-xl bg-[#1E4D2B] px-3 text-sm font-bold text-white disabled:opacity-50"><Send className="h-4 w-4" aria-hidden="true" /> Ya le transferí</button>
          </div>
        )}
      </div>
    </li>
  );
}
