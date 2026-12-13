'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Banknote, PiggyBank } from 'lucide-react';
import SomaSelect from '@/components/ui/SomaSelect';
import { apiErrorMessage, liquiditySavingsPaymentPayload } from '@/lib/apiPayloads';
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

/** Socio que puede pagar con su ahorro de cuota (GET .../liquidity/savings-sources). */
interface SavingsSource { userId: string; fullName: string; available: number }
interface SavingsSources { allowed: boolean; reason: string | null; members: SavingsSource[] }
const shortDate = (d: string) => new Date(d).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Guayaquil' });

/**
 * Pago sobre el total de una persona en Detalle de Capital: escribe cuánto paga y se reparte
 * del egreso más antiguo al más nuevo. Cada deuda muestra una barra con lo ya pagado (gris),
 * lo que cubre este pago (verde) y lo que seguirá debiendo.
 *
 * «Con su ahorro» (docs/pago-de-egreso-con-ahorro.md): desde diciembre, el admin elige qué socio
 * paga con su ahorro de cuota. No entra dinero a la caja; ese socio recibe menos en el cierre.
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
    const [mode, setMode] = useState<'cash' | 'savings'>('cash');
    const [sources, setSources] = useState<SavingsSources | null>(null);
    const [payerId, setPayerId] = useState('');

    useEffect(() => {
        if (mode !== 'savings' || sources) return;
        let alive = true;
        fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/liquidity/savings-sources`)
            .then(async (res) => {
                const body: unknown = await res.json().catch(() => null);
                if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo leer el ahorro de los socios'));
                if (alive) setSources(body as SavingsSources);
            })
            .catch((e: unknown) => {
                if (alive) setSources({ allowed: false, reason: e instanceof Error ? e.message : 'No se pudo leer el ahorro de los socios', members: [] });
            });
        return () => { alive = false; };
    }, [mode, sources, groupId]);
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
    const payer = sources?.members.find((m) => m.userId === payerId) ?? null;
    const payerName = payer ? payer.fullName.toLocaleLowerCase('es') : '';
    const short = mode === 'savings' && !!payer && plan.applied > payer.available + 0.004;
    const savingsBlocked = mode === 'savings' && (!sources?.allowed || !payer || short);
    const blocked = busy || invalid || plan.excess > 0 || plan.applied <= 0 || savingsBlocked;

    async function pay() {
        if (blocked) return;
        setBusy(true);
        try {
            const movementIds = debts.map((d) => d.id);
            const res = mode === 'savings'
                ? await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/liquidity/movements/pay-with-savings`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(liquiditySavingsPaymentPayload({ movementIds, userId: payerId, amount: typed })),
                })
                : await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/liquidity/movements/pay-many`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(typed > 0 ? { movementIds, amount: typed } : { movementIds }),
                });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo registrar el pago'));
            const left = plan.pending - plan.applied;
            if (mode === 'savings' && payer) {
                toast.success(`${money(plan.applied)} pagados con el ahorro de ${payerName}. En el cierre recibirá ${money(plan.applied)} menos.`);
            } else {
                toast.success(left > 0 ? `Pago de ${money(plan.applied)} registrado · ${label} aún debe ${money(left)}` : `${label} quedó al día`);
            }
            onPaid();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo registrar el pago');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="border-b border-slate-100 bg-emerald-50/50 px-4 py-4 sm:px-5">
            <div role="radiogroup" aria-label="¿Con qué paga?" className="mb-3 grid grid-cols-2 gap-2 sm:max-w-md">
                {([
                    { id: 'cash', text: 'Entrega dinero', Icon: Banknote },
                    { id: 'savings', text: 'Con su ahorro', Icon: PiggyBank },
                ] as const).map(({ id, text, Icon }) => (
                    <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={mode === id}
                        onClick={() => setMode(id)}
                        className={`press flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold transition ${mode === id ? 'border-emerald-600 bg-white text-emerald-800 shadow-sm' : 'border-transparent bg-white/60 text-slate-500 hover:bg-white'}`}
                    >
                        <Icon size={16} aria-hidden="true" />{text}
                    </button>
                ))}
            </div>

            {mode === 'savings' && (
                <div className="mb-3 rounded-xl bg-white p-3 ring-1 ring-emerald-100">
                    {!sources ? (
                        <div className="skeleton h-11 rounded-xl" aria-label="Cargando el ahorro de los socios" />
                    ) : !sources.allowed ? (
                        <p className="text-sm font-bold text-amber-700">{sources.reason}</p>
                    ) : sources.members.length === 0 ? (
                        <p className="text-sm text-slate-600">Ningún socio tiene ahorro de cuota disponible.</p>
                    ) : (
                        <>
                            <SomaSelect
                                label="¿Quién paga con su ahorro?"
                                value={payerId}
                                onChange={setPayerId}
                                options={[
                                    { value: '', label: 'Elige al socio…' },
                                    ...sources.members.map((m) => ({ value: m.userId, label: `${m.fullName} · ${money(m.available)} ahorrados` })),
                                ]}
                            />
                            <p className="mt-2 text-xs text-slate-600">
                                {payer
                                    ? short
                                        ? <b className="text-rose-600">A <span className="capitalize">{payerName}</span> solo le quedan {money(payer.available)} de ahorro de cuota.</b>
                                        : <>No entra dinero a la caja: se descuenta de lo que <b className="capitalize">{payerName}</b> recibe en el cierre del ciclo (le quedarán {money(payer.available - plan.applied)} de ahorro de cuota). El interés que ya ganó no cambia.</>
                                    : 'Se toma de su ahorro de cuota y se descuenta de lo que recibe en el cierre del ciclo.'}
                            </p>
                        </>
                    )}
                </div>
            )}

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
                        {busy ? 'Registrando…' : mode === 'savings' ? `Pagar ${money(plan.applied)} con ahorro` : `Pagar ${money(plan.applied)}`}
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
