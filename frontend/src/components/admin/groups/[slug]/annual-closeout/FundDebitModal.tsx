"use client";

import { useEffect, useMemo, useState } from 'react';
import SomaSelect from '@/components/ui/SomaSelect';
import { fundChargeLabel } from '@/lib/closeoutFund';
import { money, responseOrError } from './closeoutShared';
import type { CloseoutMember } from './closeoutShared';

type FundCharge = { id: string; type: string; period: string; pendingBase: number; fine: number; total: number };
type Plan = { available: number; owed: number; total: number; remainingAfter: number; items: { id: string; amount: number; fine: number }[]; beneficiaryName: string };

/**
 * «Descontar» del fondo del cierre (docs/fondo-del-cierre.md): pagar valores pendientes con lo
 * que le toca al socio. Por defecto los suyos; puede ser cualquier persona del grupo. Primero se
 * ve cuánto se paga y cuánto le queda; nada se mueve hasta confirmar. No manda mensajes.
 */
export function FundDebitModal({ baseUrl, owner, members, onClose, onDone }: {
  baseUrl: string;
  owner: CloseoutMember;
  members: CloseoutMember[];
  onClose: () => void;
  onDone: () => Promise<void> | void;
}) {
  const [beneficiary, setBeneficiary] = useState(owner.userId);
  const [charges, setCharges] = useState<FundCharge[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let alive = true;
    setCharges(null);
    setPlan(null);
    setError('');
    responseOrError(fetch(`${baseUrl}/fund/charges/${encodeURIComponent(beneficiary)}`, { cache: 'no-store' }))
      .then((body: { charges: FundCharge[] }) => {
        if (!alive) return;
        setCharges(body.charges);
        setPicked(new Set(body.charges.map((c) => c.id)));
      })
      .catch((cause: Error) => alive && setError(cause.message));
    return () => { alive = false; };
  }, [baseUrl, beneficiary]);

  const options = useMemo(() => [
    { value: owner.userId, label: `${owner.fullName} (sus propios valores)` },
    ...members.filter((m) => m.userId !== owner.userId).map((m) => ({ value: m.userId, label: m.fullName })),
  ], [members, owner]);
  const pickedTotal = (charges ?? []).filter((c) => picked.has(c.id)).reduce((sum, c) => sum + c.total, 0);

  const send = async (preview: boolean) => {
    setBusy(true);
    setError('');
    try {
      const body = await responseOrError(fetch(`${baseUrl}/fund/debits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: owner.userId, beneficiaryUserId: beneficiary, chargeIds: [...picked], preview, idempotencyKey: key }),
      }));
      if (preview) setPlan(body as Plan);
      else {
        await onDone();
        onClose();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo descontar');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => {
    setPlan(null);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  return (
    <div className="soma-sheet fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="fund-debit-title">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div>
          <h3 id="fund-debit-title" className="font-display text-xl font-extrabold text-slate-950">Descontar de su fondo</h3>
          <p className="mt-1 text-sm text-slate-600">{owner.fullName} · en su fondo <b className="tabular-nums">{money(owner.remaining)}</b></p>
        </div>
        <SomaSelect label="Pagar valores de" value={beneficiary} options={options} onChange={(value) => { setBeneficiary(value); }} accent="amber" />

        {charges === null && !error && <div className="skeleton h-24 rounded-xl" aria-label="Cargando valores" />}
        {charges && charges.length === 0 && (
          <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">No tiene valores pendientes que se puedan pagar con el fondo. Las cuotas y el agasajo no se pagan así: son su ahorro.</p>
        )}
        {charges && charges.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold text-slate-700">Qué se paga (del más antiguo al más nuevo)</legend>
            {charges.map((charge) => (
              <label key={charge.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2">
                <input type="checkbox" checked={picked.has(charge.id)} onChange={() => toggle(charge.id)} className="h-5 w-5 accent-[#C9A24A]" />
                <span className="flex-1 text-sm text-slate-800">
                  {fundChargeLabel(charge.type, charge.period)}
                  {charge.fine > 0.009 && <span className="block text-xs text-rose-700">Incluye multa al día de {money(charge.fine)}</span>}
                </span>
                <span className="font-mono text-sm font-bold tabular-nums">{money(charge.total)}</span>
              </label>
            ))}
            <p className="text-right text-sm text-slate-600">Elegido: <b className="tabular-nums">{money(pickedTotal)}</b></p>
          </fieldset>
        )}

        {plan && (
          <div className="rounded-xl border border-[#C9A24A]/50 bg-[#FBF7EC] p-4 text-sm text-[#3E2E08]">
            <p>Se pagan <b className="tabular-nums">{money(plan.total)}</b> de valores de {plan.beneficiaryName}.</p>
            {plan.total + 0.009 < pickedTotal && <p className="mt-1">El fondo no alcanza para todo: el último valor queda pagado en parte.</p>}
            <p className="mt-1">Le quedan <b className="tabular-nums">{money(plan.remainingAfter)}</b> en su fondo. La caja no cambia: el dinero ya estaba en el grupo.</p>
          </div>
        )}
        {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{error}</p>}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-600 ring-1 ring-slate-200">Cancelar</button>
          {plan ? (
            <button type="button" disabled={busy} onClick={() => void send(false)} className="press min-h-11 rounded-xl bg-[#1E4D2B] px-4 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Descontando…' : `Descontar ${money(plan.total)}`}</button>
          ) : (
            <button type="button" disabled={busy || picked.size === 0 || !charges?.length} onClick={() => void send(true)} className="press min-h-11 rounded-xl bg-[#C9A24A] px-4 text-sm font-bold text-[#13251A] disabled:opacity-50">{busy ? 'Calculando…' : 'Ver cuánto se paga'}</button>
          )}
        </div>
      </div>
    </div>
  );
}
