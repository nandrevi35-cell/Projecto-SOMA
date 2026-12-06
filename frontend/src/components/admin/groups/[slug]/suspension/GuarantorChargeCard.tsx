'use client';

import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import type { GuarantorChargeSummary } from '@/lib/families';

const fmt = (value: number) => `$${value.toFixed(2)}`;

/**
 * «Cobrar al aval» en Estado y suspensión (docs/familias-y-avales.md): muestra con una vista
 * previa exacta (calculada por el backend sin mover dinero) cuánto sale del ahorro del socio y
 * cuánto del de su aval. No se muestra si el socio no tiene aval.
 */
export default function GuarantorChargeCard({ groupId, memberId, onDone, refreshKey }: {
    groupId: string; memberId: string; onDone?: () => void; refreshKey?: unknown;
}) {
    const [preview, setPreview] = useState<GuarantorChargeSummary | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const url = `/api/admin/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberId)}/guarantor-charge`;

    useEffect(() => {
        let cancelled = false;
        setPreview(null);
        fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preview: true }) })
            .then(async (res) => { if (res.ok && !cancelled) setPreview(await res.json() as GuarantorChargeSummary); })
            .catch(() => { });
        return () => { cancelled = true; };
    }, [url, refreshKey]);

    if (!preview) return null;
    const name = (text: string) => <span className="capitalize">{text.toLowerCase()}</span>;

    const apply = async () => {
        setBusy(true);
        try {
            const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preview: false }) });
            const data = await res.json().catch(() => null) as GuarantorChargeSummary | null;
            if (!res.ok || !data) throw new Error(apiErrorMessage(data, 'No se pudo cobrar al aval'));
            toast.success(`Se cubrieron ${fmt(data.fromMember + data.fromGuarantor)}${data.fromGuarantor > 0 ? `, ${fmt(data.fromGuarantor)} del aval` : ''}`);
            setConfirming(false);
            onDone?.();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'No se pudo cobrar al aval');
        } finally { setBusy(false); }
    };

    const covered = preview.fromMember + preview.fromGuarantor;
    return (
        <section aria-labelledby="guarantor-charge-title" className="rounded-2xl border border-[#E9D9A8] bg-[#FBF6E8] p-5">
            <div className="flex items-start gap-3">
                <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#F5ECD3] text-[#7A5B12]"><ShieldCheck size={20} /></span>
                <div className="min-w-0 flex-1">
                    <h3 id="guarantor-charge-title" className="font-display text-lg font-extrabold text-[#13251A]">Aval: {name(preview.guarantorName)}</h3>
                    <p className="text-sm text-[#5B4A1E]">Responde con su ahorro por lo que {name(preview.memberName)} deje vencido sin pagar.</p>
                </div>
            </div>
            {preview.debt <= 0 ? <p className="mt-3 text-sm text-[#5B4A1E]">No tiene pagos vencidos: no hay nada que cobrar. Lo que aún no vence no se cobra al aval.</p> : <>
                <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                        ['Vencido', preview.debt],
                        ['De su ahorro', preview.fromMember],
                        ['Del aval', preview.fromGuarantor],
                        ['Seguiría debiendo', preview.stillOwed],
                    ].map(([label, value]) => (
                        <div key={String(label)} className="rounded-xl bg-white p-3">
                            <dt className="text-xs font-bold text-[#6B5A2E]">{label}</dt>
                            <dd className="font-display text-xl font-extrabold text-[#13251A]">{fmt(Number(value))}</dd>
                        </div>
                    ))}
                </dl>
                {preview.lentSavings > 0 && <p className="mt-2 text-xs text-[#6B5A2E]">{fmt(preview.lentSavings)} de ahorro están prestados y se podrán usar cuando vuelvan.</p>}
                {covered > 0 && (confirming ? (
                    <div className="mt-4 flex flex-col gap-2 rounded-xl bg-white p-3 sm:flex-row sm:items-center">
                        <p className="flex-1 text-sm text-[#13251A]">Se cubren {fmt(covered)} de sus pagos vencidos{preview.fromGuarantor > 0 ? <> y se le avisa por WhatsApp a {name(preview.guarantorName)}</> : ''}. Se puede deshacer desde el historial.</p>
                        <div className="flex gap-2">
                            <button type="button" disabled={busy} onClick={() => void apply()} className="min-h-11 flex-1 rounded-xl bg-[#1E4D2B] px-4 text-sm font-extrabold text-[#F6F5F0] disabled:opacity-50 sm:flex-none">{busy ? 'Cobrando…' : 'Confirmar'}</button>
                            <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="min-h-11 rounded-xl px-4 text-sm font-bold text-[#4B5A50] hover:bg-[#EEF4EF]">Cancelar</button>
                        </div>
                    </div>
                ) : (
                    <button type="button" onClick={() => setConfirming(true)} className="mt-4 min-h-11 w-full rounded-xl bg-[#1E4D2B] px-4 text-sm font-extrabold text-[#F6F5F0] sm:w-auto">
                        {preview.fromGuarantor > 0 ? 'Cobrar al aval' : 'Cubrir con su propio ahorro'}
                    </button>
                ))}
                {covered === 0 && <p className="mt-3 text-sm text-[#5B4A1E]">Ni el socio ni su aval tienen ahorro disponible para cubrirlo.</p>}
            </>}
        </section>
    );
}
