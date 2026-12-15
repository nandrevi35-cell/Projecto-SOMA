'use client';

import { useEffect, useMemo, useState } from 'react';
import { PiggyBank, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage, payWithSavingsPayload } from '@/lib/apiPayloads';
import { money } from '@/lib/capitalBooks';

/** Conceptos que se pueden pagar con ahorro (los mismos que liquida la Suspensión). */
export const PAYABLE_WITH_SAVINGS: Record<string, string> = {
    fee: 'Cuota',
    agasajo: 'Agasajo',
    adminFee: 'Gestión',
    loan_capital: 'Préstamo (capital)',
    loan_interest: 'Préstamo (interés)',
    loan_payment: 'Cuota de préstamo',
    fine: 'Multa',
};

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const periodLabel = (period: string) => {
    const [y, m] = period.split('-').map(Number);
    return m ? `${MONTHS[m - 1]} ${y}` : period;
};

export interface SavingsCharge { id: string; type: string; period: string; pending: number }
export interface SavingsPerson { id: string; name: string }

interface Preview { available: number; debt: number; applied: number; paid: Array<{ id: string; covered: number; fine: number }> }

/**
 * «Pagar con ahorro» (docs/pagar-con-ahorro.md): paga cargos del socio con el ahorro de cuota de
 * una persona del grupo (él mismo por defecto). Solo desde diciembre: el botón no aparece antes.
 * Siempre muestra primero cuánto se pagaría; nada se mueve hasta «Pagar».
 */
export default function PayWithSavingsDialog({ groupId, memberId, memberName, people, charges, onDone, onClose }: {
    groupId: string;
    memberId: string;
    memberName: string;
    people: SavingsPerson[];
    charges: SavingsCharge[];
    onDone: () => void;
    onClose: () => void;
}) {
    const [sourceId, setSourceId] = useState(memberId);
    const [selected, setSelected] = useState<string[]>(() => charges.map((c) => c.id));
    const [preview, setPreview] = useState<Preview | null>(null);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const ordered = useMemo(() => charges.filter((c) => selected.includes(c.id)).map((c) => c.id), [charges, selected]);

    const call = async (previewOnly: boolean) => {
        const res = await fetch(`/api/admin/charges/group/${encodeURIComponent(groupId)}/member/${encodeURIComponent(memberId)}/pay-with-savings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payWithSavingsPayload({ sourceUserId: sourceId, chargeIds: ordered, preview: previewOnly })),
        });
        const body = await res.json().catch(() => null) as Preview | null;
        if (!res.ok || !body) throw new Error(apiErrorMessage(body, 'No se pudo calcular el pago con ahorro'));
        return body;
    };

    useEffect(() => {
        if (ordered.length === 0) { setPreview(null); return; }
        let cancelled = false;
        setLoading(true);
        setError(null);
        call(true)
            .then((p) => { if (!cancelled) setPreview(p); })
            .catch((e: unknown) => { if (!cancelled) { setPreview(null); setError(e instanceof Error ? e.message : 'No se pudo calcular'); } })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sourceId, ordered.join(',')]);

    const pay = async () => {
        setBusy(true);
        try {
            const done = await call(false);
            toast.success(`Pagado con ahorro: ${money(done.applied)}`);
            onDone();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo pagar con ahorro');
        } finally {
            setBusy(false);
        }
    };

    const sourceName = people.find((p) => p.id === sourceId)?.name ?? memberName;
    const covered = new Map((preview?.paid ?? []).map((p) => [p.id, p.covered]));

    return (
        <div className="soma-sheet fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={busy ? undefined : onClose}>
            <div role="dialog" aria-modal="true" aria-labelledby="pay-savings-title" onClick={(e) => e.stopPropagation()}
                className="relative flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-[26px] bg-white shadow-2xl">
                <div className="border-b border-slate-100 p-5 pr-14">
                    <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
                    <h2 id="pay-savings-title" className="flex items-center gap-2 font-display text-xl font-extrabold text-[#1E4D2B]"><PiggyBank className="h-5 w-5 text-[#C9A24A]" aria-hidden="true" />Pagar con ahorro</h2>
                    <p className="mt-1 text-sm text-slate-600">Valores pendientes de <b>{memberName}</b>, pagados con ahorro de cuota. No entra dinero a la caja: en el cierre se le devuelve menos a quien pone el ahorro.</p>
                </div>
                <div className="flex-1 space-y-4 overflow-y-auto p-5">
                    <label className="block">
                        <span className="text-sm font-bold text-slate-800">¿De quién es el ahorro?</span>
                        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} disabled={busy}
                            className="mt-1 min-h-12 w-full rounded-2xl border border-slate-300 bg-white px-3 text-base text-slate-900">
                            {people.map((p) => <option key={p.id} value={p.id}>{p.id === memberId ? `${p.name} (su propio ahorro)` : p.name}</option>)}
                        </select>
                    </label>
                    <fieldset>
                        <legend className="text-sm font-bold text-slate-800">Qué se paga</legend>
                        {charges.length === 0 && <p className="mt-2 text-sm text-slate-500">No tiene valores pendientes.</p>}
                        <ul className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200">
                            {charges.map((c) => (
                                <li key={c.id}>
                                    <label className="flex min-h-12 items-center gap-3 px-3 py-2">
                                        <input type="checkbox" className="h-5 w-5 accent-[#1E4D2B]" checked={selected.includes(c.id)} disabled={busy}
                                            onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)))} />
                                        <span className="flex-1 text-sm text-slate-800">{PAYABLE_WITH_SAVINGS[c.type] ?? c.type} · {periodLabel(c.period)}</span>
                                        <span className="text-sm font-bold text-slate-700">{money(c.pending)}</span>
                                        {covered.has(c.id) && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">{money(covered.get(c.id) ?? 0)}</span>}
                                    </label>
                                </li>
                            ))}
                        </ul>
                        <p className="mt-1 text-xs text-slate-500">Se pagan en este orden. Las multas se calculan al día de hoy.</p>
                    </fieldset>
                    <div aria-live="polite" className="rounded-2xl bg-[#FBF7EC] p-4 text-sm text-slate-800 ring-1 ring-[#C9A24A]/40">
                        {loading ? 'Calculando…'
                            : error ? <span className="text-rose-700">{error}</span>
                            : preview ? <>
                                <p>Ahorro de cuota disponible de <b>{sourceName}</b>: <b>{money(preview.available)}</b></p>
                                <p>Lo elegido suma <b>{money(preview.debt)}</b> con multas.</p>
                                <p className="mt-1 font-bold text-[#1E4D2B]">{preview.applied > 0 ? `Se pagan ${money(preview.applied)}${preview.applied < preview.debt ? ' (no alcanza para todo)' : ''}.` : 'No hay ahorro para pagar nada.'}</p>
                            </>
                            : 'Elige al menos un valor.'}
                    </div>
                </div>
                <div className="flex flex-col-reverse gap-2 border-t border-slate-100 p-4 sm:flex-row sm:justify-end">
                    <button type="button" onClick={onClose} disabled={busy} className="min-h-11 rounded-xl px-4 text-sm font-bold text-slate-600 ring-1 ring-slate-200">Cancelar</button>
                    <button type="button" onClick={() => void pay()} disabled={busy || loading || !preview || preview.applied <= 0}
                        className="min-h-11 rounded-xl bg-[#1E4D2B] px-5 text-sm font-bold text-white disabled:opacity-50">
                        {busy ? 'Pagando…' : preview && preview.applied > 0 ? `Pagar ${money(preview.applied)}` : 'Pagar'}
                    </button>
                </div>
            </div>
        </div>
    );
}
