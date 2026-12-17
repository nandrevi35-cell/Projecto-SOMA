'use client';

import { useCallback, useEffect, useState } from 'react';
import { MessageCircle, PiggyBank, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { money } from '@/lib/capitalBooks';
import { roundMoney } from '@/utils/money';
import { somaConfirm } from '@/components/ui/SomaDialog';
import { useAdminAccess } from '@/context/AdminAccessContext';

interface ActionRow {
    id: string;
    performed_at: string;
    undone_at: string | null;
    snapshot?: { kind?: string; sourceUserId?: string; chargeChanges?: Array<{ paidAmountBefore: number; paidAmountAfter: number }> } | null;
}

/** Lo pagado en una acción: lo que subió `paid_amount` en cada cargo tocado. Puro. */
export function savingsPaymentAmount(row: ActionRow): number {
    return roundMoney((row.snapshot?.chargeChanges ?? []).reduce((sum, c) => sum + (Number(c.paidAmountAfter) - Number(c.paidAmountBefore)), 0));
}

/**
 * Pagos con ahorro del socio (docs/pagar-con-ahorro.md), en su propio panel de pago: cuánto, con
 * el ahorro de quién, «Enviar avisos» (no repite uno ya enviado) y «Deshacer».
 */
export default function SavingsPaymentsList({ groupId, memberId, nameOf, refreshKey, onChanged }: {
    groupId: string;
    memberId: string;
    nameOf: (userId: string) => string;
    refreshKey?: number;
    onChanged: () => void;
}) {
    const { sendWhatsApp } = useAdminAccess();
    const [rows, setRows] = useState<ActionRow[]>([]);
    const [busy, setBusy] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch(`/api/admin/charges/group/${encodeURIComponent(groupId)}/member/${encodeURIComponent(memberId)}/actions`, { cache: 'no-store' });
            const body = res.ok ? await res.json() as ActionRow[] : [];
            setRows((Array.isArray(body) ? body : []).filter((r) => r.snapshot?.kind === 'pay_with_savings'));
        } catch {
            setRows([]);
        }
    }, [groupId, memberId]);

    useEffect(() => { void load(); }, [load, refreshKey]);

    const notify = async (id: string) => {
        setBusy(id);
        try {
            const res = await fetch(`/api/admin/charges/actions/${encodeURIComponent(id)}/notify-savings-payment`, { method: 'POST' });
            const body = await res.json().catch(() => null) as { queued?: number; message?: string } | null;
            if (!res.ok) throw new Error(body?.message || 'No se pudieron enviar los avisos');
            if ((body?.queued ?? 0) > 0) toast.success(body?.queued === 1 ? 'Se envió 1 aviso por WhatsApp' : `Se enviaron ${body?.queued} avisos por WhatsApp`);
            else toast.info('Los avisos de este pago ya se habían enviado (o nadie tiene WhatsApp registrado).');
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudieron enviar los avisos');
        } finally {
            setBusy(null);
        }
    };

    const undo = async (id: string) => {
        if (!(await somaConfirm({ title: '¿Deshacer este pago con ahorro?', message: 'Los valores vuelven a quedar pendientes y el ahorro vuelve a quien lo puso.', confirmText: 'Sí, deshacer', danger: true }))) return;
        setBusy(id);
        try {
            const res = await fetch(`/api/admin/charges/group/${encodeURIComponent(groupId)}/member/${encodeURIComponent(memberId)}/actions/${encodeURIComponent(id)}/undo`, { method: 'POST' });
            const body = await res.json().catch(() => null) as { message?: string } | null;
            if (!res.ok) throw new Error(body?.message || 'No se pudo deshacer');
            toast.success('Pago con ahorro deshecho');
            await load();
            onChanged();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo deshacer');
        } finally {
            setBusy(null);
        }
    };

    if (rows.length === 0) return null;
    return (
        <section aria-label="Pagado con ahorro" className="border-b border-[#E6D7AE] bg-[#FBF7EC] px-4 py-3">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#6B5414]"><PiggyBank className="h-4 w-4" aria-hidden="true" />Pagado con ahorro</h3>
            <ul className="mt-2 space-y-2">
                {rows.map((row) => {
                    const source = row.snapshot?.sourceUserId;
                    const from = !source || source === memberId ? 'su propio ahorro' : `el ahorro de ${nameOf(source)}`;
                    return (
                        <li key={row.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-[#E6D7AE]">
                            <div className="min-w-0 flex-1 text-sm text-slate-700">
                                <b>{money(savingsPaymentAmount(row))}</b> con {from}
                                <span className="block text-xs text-slate-500">{new Date(row.performed_at).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' })}{row.undone_at ? ' · deshecho' : ''}</span>
                            </div>
                            {!row.undone_at && <>
                                {sendWhatsApp && <button type="button" onClick={() => void notify(row.id)} disabled={busy !== null}
                                    className="flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50 disabled:opacity-50">
                                    <MessageCircle className="h-3.5 w-3.5" />{busy === row.id ? 'Enviando…' : 'Enviar avisos'}
                                </button>}
                                <button type="button" onClick={() => void undo(row.id)} disabled={busy !== null}
                                    className="flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-bold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50">
                                    <Undo2 className="h-3.5 w-3.5" />Deshacer
                                </button>
                            </>}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
