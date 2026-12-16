'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { apiErrorMessage, externalSalePayload } from '@/lib/apiPayloads';
import { BRAND, BUCKET_STYLE, money, type FundingBucket, type GroupBooks, type VentureFundings } from '@/lib/capitalBooks';
import { CapitalDialog, fieldClass, labelClass, primaryButton, secondaryButton } from '@/components/capital/visuals';
import { somaPrompt } from '@/components/ui/SomaDialog';

interface ExternalSale { id: string; amount: number; sold_at: string; buyer_note: string | null; reversed_at: string | null; reversed_reason: string | null }

/** Detalle de un préstamo o actividad financiado: quién puso cuánto, qué volvió y, en una actividad, sus ventas externas. */
export default function VentureDetailDialog({ venture, onClose, onChanged }: { venture: GroupBooks['ventures'][number]; onClose: () => void; onChanged: () => void }) {
    const [data, setData] = useState<VentureFundings | null>(null);
    const [sales, setSales] = useState<ExternalSale[]>([]);
    const [error, setError] = useState('');
    const [form, setForm] = useState<{ amount: string; buyerNote: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const isActivity = venture.kind === 'activity';

    const load = useCallback(async () => {
        try {
            const base = isActivity ? `/api/admin/capital/activities/${venture.id}/fundings` : `/api/admin/capital/loans/${venture.id}/fundings`;
            const [fundRes, salesRes] = await Promise.all([
                fetch(base, { cache: 'no-store' }),
                isActivity ? fetch(`/api/admin/extra-activities/${venture.id}/external-sales`, { cache: 'no-store' }) : Promise.resolve(null),
            ]);
            const fund = await fundRes.json().catch(() => null);
            if (!fundRes.ok) throw new Error(apiErrorMessage(fund, 'No se pudo cargar quién lo financió'));
            setData(fund as VentureFundings);
            if (salesRes) setSales(salesRes.ok ? ((await salesRes.json()) as ExternalSale[]) : []);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudo cargar el detalle');
        }
    }, [isActivity, venture.id]);
    useEffect(() => { load(); }, [load]);

    const byBucket = useMemo(() => {
        const groups: Partial<Record<FundingBucket, VentureFundings['shares']>> = {};
        for (const s of data?.shares ?? []) (groups[s.bucket] ??= []).push(s);
        return (['extra', 'agasajo', 'fee', 'soma'] as FundingBucket[]).filter((b) => groups[b]?.length).map((b) => ({ bucket: b, shares: groups[b]! }));
    }, [data]);
    const maxFunded = Math.max(1, ...(data?.shares ?? []).map((s) => s.funded));

    async function registerSale() {
        if (!form) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/extra-activities/${venture.id}/external-sales`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(externalSalePayload({ amount: form.amount, buyerNote: form.buyerNote, idempotencyKey: crypto.randomUUID() })),
            });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo registrar la venta'));
            toast.success('Venta registrada');
            setForm(null);
            await load();
            onChanged();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo registrar la venta');
        } finally {
            setBusy(false);
        }
    }

    async function reverseSale(sale: ExternalSale) {
        const reason = await somaPrompt({ title: '¿Anular esta venta?', message: 'Queda registrado quién la anuló y por qué.', label: '¿Por qué se anula?', confirmText: 'Anular venta' });
        if (!reason) return;
        const res = await fetch(`/api/admin/extra-activities/${venture.id}/external-sales/${sale.id}/reverse`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) { toast.error(apiErrorMessage(body, 'No se pudo anular la venta')); return; }
        toast.success('Venta anulada');
        await load();
        onChanged();
    }

    const recovered = venture.principal > 0 ? Math.min(1, venture.capitalReturned / venture.principal) : 0;
    return (
        <CapitalDialog
            title={venture.title}
            subtitle={`${isActivity ? 'Actividad' : 'Préstamo'} de ${money(venture.principal)}`}
            onClose={onClose}
            busy={busy}
        >
            <div className="flex flex-col gap-5">
                <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-[20px] bg-white p-3"><p className="text-xs text-[#4B5A50]">{isActivity ? 'Invertido' : 'Prestado'}</p><p className="font-display text-xl font-extrabold">{money(venture.principal)}</p></div>
                    <div className="rounded-[20px] bg-white p-3"><p className="text-xs text-[#4B5A50]">Recuperado</p><p className="font-display text-xl font-extrabold">{Math.round(recovered * 100)} %</p></div>
                    <div className="rounded-[20px] bg-[#C9A24A] p-3 text-[#10301B]"><p className="text-xs font-semibold">Ganancia</p><p className="font-display text-xl font-extrabold">+{money(venture.earned)}</p></div>
                </div>

                {error && <p role="alert" className="rounded-2xl bg-[#FCE8EC] p-3 text-sm text-[#7F1730]">{error}</p>}
                {!data && !error && <p className="text-sm text-[#4B5A50]">Cargando…</p>}
                {byBucket.map(({ bucket, shares }) => (
                    <section key={bucket} className="flex flex-col gap-2">
                        <h3 className="flex items-center gap-2 text-sm font-extrabold"><span className="h-3 w-3 rounded-[3px]" style={{ background: BUCKET_STYLE[bucket].color }} />{BUCKET_STYLE[bucket].label}</h3>
                        {shares.map((s) => (
                            <div key={`${s.bucket}-${s.userId ?? 'soma'}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-2xl bg-white px-3 py-2">
                                <span className="truncate text-sm font-bold capitalize">{s.name.toLowerCase()} <span className="font-normal text-[#4B5A50]">· {s.percent} %</span></span>
                                <span className="text-right font-display font-extrabold">{money(s.funded)}</span>
                                <span className="flex h-2 overflow-hidden rounded-full bg-[#F1F0EA]">
                                    <span style={{ width: `${(s.funded / maxFunded) * 100}%`, background: BUCKET_STYLE[bucket].color }} />
                                </span>
                                <span className="text-right text-xs font-bold" style={{ color: s.earned > 0 ? BRAND.goldText : BRAND.muted }}>{s.earned > 0 ? `+${money(s.earned)}` : `volvió ${money(s.capitalReturned)}`}</span>
                            </div>
                        ))}
                    </section>
                ))}

                {isActivity && (
                    <section className="flex flex-col gap-2">
                        <h3 className="text-sm font-extrabold">Ventas a personas de fuera</h3>
                        {sales.length === 0 && <p className="text-sm text-[#4B5A50]">Ninguna todavía.</p>}
                        {sales.map((s) => (
                            <div key={s.id} className={`flex items-center gap-3 rounded-2xl bg-white px-3 py-2 ${s.reversed_at ? 'opacity-60' : ''}`}>
                                <span className="min-w-0 flex-1 text-sm"><b>{money(s.amount)}</b> · {new Date(s.sold_at).toLocaleDateString('es-EC', { day: 'numeric', month: 'short' })}{s.buyer_note ? ` · ${s.buyer_note}` : ''}{s.reversed_at ? ` · anulada: ${s.reversed_reason}` : ''}</span>
                                {!s.reversed_at && <button type="button" onClick={() => reverseSale(s)} className="min-h-11 rounded-xl px-3 text-sm font-bold text-[#9F1239] hover:bg-[#FCE8EC]">Anular</button>}
                            </div>
                        ))}
                        {form ? (
                            <div className="flex flex-col gap-3 rounded-[22px] bg-white p-4">
                                <label className={labelClass}>Monto
                                    <input inputMode="decimal" className={fieldClass} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="40.00" />
                                </label>
                                <label className={labelClass}>Comprador o nota (opcional)
                                    <input className={fieldClass} value={form.buyerNote} onChange={(e) => setForm({ ...form, buyerNote: e.target.value })} placeholder="Vecino del barrio" />
                                </label>
                                <div className="flex gap-2">
                                    <button type="button" className={secondaryButton} onClick={() => setForm(null)} disabled={busy}>Cancelar</button>
                                    <button type="button" className={primaryButton} onClick={registerSale} disabled={busy || !(Number(form.amount) > 0)}>{busy ? 'Guardando…' : 'Registrar venta'}</button>
                                </div>
                            </div>
                        ) : (
                            <button type="button" onClick={() => setForm({ amount: '', buyerNote: '' })} className="min-h-12 rounded-2xl border-2 border-dashed border-[#9FB0A4] text-[15px] font-bold hover:bg-white">+ Venta a alguien de fuera</button>
                        )}
                    </section>
                )}
            </div>
        </CapitalDialog>
    );
}
