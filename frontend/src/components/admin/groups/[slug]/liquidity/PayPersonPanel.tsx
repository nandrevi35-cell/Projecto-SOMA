'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { distributeLiquidityPayment } from '@/lib/liquidityPayment';

export interface PayableMovement {
    id: string;
    type: 'in' | 'out';
    amount: string;
    paid_amount: string;
    date: string;
    created_at?: string | null;
}

const money = (n: number) => `$${n.toFixed(2)}`;
const shortDate = (d: string) => new Date(d).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Guayaquil' });

/**
 * Pago sobre el total de una persona en Detalle de Capital: escribe cuánto paga y se reparte
 * del egreso más antiguo al más nuevo. Cada deuda muestra una barra con lo ya pagado (gris),
 * lo que cubre este pago (verde) y lo que seguirá debiendo.
 */
export default function PayPersonPanel({ groupId, label, items, onPaid, onCancel }: {
    groupId: string;
    label: string;
    items: PayableMovement[];
    onPaid: () => void;
    onCancel: () => void;
}) {
    const [value, setValue] = useState('');
    const [busy, setBusy] = useState(false);
    const debts = useMemo(() => items.filter((m) => m.type === 'out' && Number(m.amount) > Number(m.paid_amount)), [items]);
    const typed = Number(value);
    const plan = useMemo(() => distributeLiquidityPayment(debts, typed > 0 ? typed : 0), [debts, typed]);
    const share = new Map(plan.shares.map((s) => [s.id, s.amount]));
    // Mismo orden en que se abona: la deuda más antigua primero.
    const ordered = [...debts].sort((a, b) =>
        new Date(a.date).getTime() - new Date(b.date).getTime()
        || new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime()
        || a.id.localeCompare(b.id));
    const invalid = value !== '' && !(typed > 0);
    const blocked = busy || invalid || plan.excess > 0 || plan.applied <= 0;

    async function pay() {
        if (blocked) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/liquidity/movements/pay-many`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(typed > 0 ? { movementIds: debts.map((d) => d.id), amount: typed } : { movementIds: debts.map((d) => d.id) }),
            });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo registrar el pago'));
            const left = plan.pending - plan.applied;
            toast.success(left > 0 ? `Pago de ${money(plan.applied)} registrado · ${label} aún debe ${money(left)}` : `${label} quedó al día`);
            onPaid();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo registrar el pago');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="border-b border-slate-100 bg-emerald-50/50 px-4 py-4 sm:px-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <label className="flex-1">
                    <span className="mb-1 block text-xs font-bold text-slate-600">¿Cuánto paga {label.toLowerCase()}?</span>
                    <span className="relative block">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">$</span>
                        <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0.01"
                            value={value}
                            onChange={(e) => setValue(e.target.value)}
                            placeholder={plan.pending.toFixed(2)}
                            aria-label={`Monto que paga ${label}`}
                            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-base font-bold text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 sm:text-sm"
                            autoFocus
                        />
                    </span>
                </label>
                <div className="flex gap-2">
                    <button type="button" onClick={onCancel} disabled={busy} className="h-11 rounded-xl px-4 text-sm font-bold text-slate-500 hover:bg-white">Cancelar</button>
                    <button type="button" onClick={pay} disabled={blocked} className="h-11 flex-1 rounded-xl bg-emerald-600 px-5 text-sm font-black text-white shadow-md shadow-emerald-600/15 transition hover:bg-emerald-700 active:scale-95 disabled:opacity-50 sm:flex-none">
                        {busy ? 'Registrando…' : `Pagar ${money(plan.applied)}`}
                    </button>
                </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">
                {plan.excess > 0
                    ? <b className="text-rose-600">Pasa de lo que debe: el total pendiente es {money(plan.pending)}.</b>
                    : value === '' ? `Vacío = paga todo (${money(plan.pending)}). Se abona primero la deuda más antigua.` : 'Se abona primero la deuda más antigua:'}
            </p>

            <ul className="mt-3 space-y-2" aria-label="Cómo se reparte el pago">
                {ordered.map((d) => {
                    const amount = Number(d.amount);
                    const before = Number(d.paid_amount);
                    const now = share.get(d.id) ?? 0;
                    const after = amount - before - now;
                    const pct = (n: number) => `${Math.max(0, Math.min(100, (n / amount) * 100))}%`;
                    return (
                        <li key={d.id} className={`rounded-xl bg-white p-3 ring-1 ${now > 0 ? 'ring-emerald-200' : 'ring-slate-100'}`}>
                            <div className="flex items-baseline justify-between gap-3 text-xs">
                                <span className="font-bold text-slate-600">{shortDate(d.date)} · {money(amount)}</span>
                                <span className={`font-extrabold ${after <= 0.004 ? 'text-emerald-700' : now > 0 ? 'text-slate-700' : 'text-slate-400'}`}>
                                    {now > 0 ? (after <= 0.004 ? `+${money(now)} · queda pagada` : `+${money(now)} · faltan ${money(after)}`) : `faltan ${money(after)}`}
                                </span>
                            </div>
                            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-rose-100" aria-hidden="true">
                                <span className="bg-slate-300" style={{ width: pct(before) }} />
                                <span className="bg-emerald-500 transition-all" style={{ width: pct(now) }} />
                            </div>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
