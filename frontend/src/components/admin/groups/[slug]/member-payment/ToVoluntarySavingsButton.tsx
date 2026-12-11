'use client';

import { useState } from 'react';
import { PiggyBank } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage, voluntarySavingsPayload } from '@/lib/apiPayloads';
import { money } from '@/lib/capitalBooks';
import { CapitalDialog, primaryButton, secondaryButton } from '@/components/capital/visuals';
import type { ExtractedReceiptData } from './paymentPanelShared';

const todayEcuador = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());

/** ¿Mostrar el botón? Grupo «Sin cuota en diciembre» y el pago es de diciembre (o lo es hoy). */
export function showsVoluntarySavings(groupConfig: { fees?: { enabled?: unknown; skipDecember?: unknown } } | null | undefined, receiptDate?: string | null): boolean {
    const fees = groupConfig?.fees;
    if (!fees || fees.enabled === false || fees.skipDecember !== true) return false;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(receiptDate ?? '') ? receiptDate! : todayEcuador();
    return day.slice(5, 7) === '12';
}

/**
 * «Registrar con ahorro de diciembre» (docs/ahorro-voluntario-diciembre.md): el grupo no cobra la
 * cuota de diciembre, pero el socio mandó su ahorro igual. Cubre todo lo que debe (con sus multas) y
 * lo que sobra queda como su ahorro de diciembre: se devuelve en el cierre, sin multa y fuera del
 * reparto de interés. Al socio le llega la confirmación de pago de siempre.
 */
export default function ToVoluntarySavingsButton({ groupId, userId, intakeId, receipt, amount, onDone }: {
    groupId: string;
    userId: string;
    intakeId: string;
    receipt: ExtractedReceiptData | null;
    amount: number;
    onDone: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const receiptDay = /^\d{4}-\d{2}-\d{2}$/.test(receipt?.date ?? '') ? receipt!.date : '';
    const [day, setDay] = useState(receiptDay || todayEcuador());
    const valid = amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(day);

    async function submit() {
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/charges/group/${groupId}/voluntary-savings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(voluntarySavingsPayload({
                    userId,
                    amount,
                    paidAt: new Date(`${day}T12:00:00-05:00`).toISOString(),
                    receiptDate: receiptDay,
                    transactionId: receipt?.transactionId,
                    bankName: receipt?.bankName,
                    intakeId,
                })),
            });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo registrar el ahorro de diciembre'));
            const surplus = Number((body as { surplus?: number } | null)?.surplus ?? 0);
            toast.success(`Registrado: ${money(surplus)} como ahorro de diciembre`);
            setOpen(false);
            onDone();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo registrar el ahorro de diciembre');
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <button type="button" onClick={() => setOpen(true)}
                className="flex min-h-11 w-full items-center justify-center gap-2 border-b border-[#E6D7AE] bg-[#FBF5E6] px-4 text-sm font-bold text-[#6B5414] hover:bg-[#F5ECD3]">
                <PiggyBank className="h-4 w-4" aria-hidden="true" /> Registrar con ahorro de diciembre
            </button>
            {open && (
                <CapitalDialog title="Ahorro de diciembre" subtitle="Cubre todo lo que debe y guarda lo que sobra como su ahorro de diciembre." onClose={() => setOpen(false)} busy={busy}
                    footer={<><button type="button" className={secondaryButton} onClick={() => setOpen(false)} disabled={busy}>Cancelar</button>
                        <button type="button" className={primaryButton} onClick={submit} disabled={busy || !valid}>{busy ? 'Guardando…' : `Registrar ${money(amount)}`}</button></>}>
                    <div className="flex flex-col gap-3 text-sm">
                        <div className="rounded-[22px] bg-white p-4">
                            <p className="text-xs font-bold uppercase tracking-wide text-[#4B5A50]">Comprobante</p>
                            <p className="font-display text-3xl font-extrabold">{money(amount)}</p>
                            <p className="mt-1 text-[#4B5A50]">{[receipt?.bankName, receipt?.transactionId && `N.º ${receipt.transactionId}`, receipt?.date].filter(Boolean).join(' · ') || 'Sin datos del banco'}</p>
                        </div>
                        <label className="flex flex-col gap-1 font-semibold text-[#1F2A22]">
                            Fecha del pago
                            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} disabled={busy || Boolean(receiptDay)}
                                className="min-h-11 rounded-2xl border border-[#D8DDD3] bg-white px-3 text-base font-normal disabled:opacity-70" />
                            {receiptDay && <span className="text-xs font-normal text-[#4B5A50]">La del comprobante.</span>}
                        </label>
                        <ul className="list-disc space-y-1 pl-5 text-[#4B5A50]">
                            <li>Primero se paga todo lo que debe, con sus multas.</li>
                            <li>Lo que sobra (al menos $1) queda como su cuota de diciembre: se le devuelve en el cierre y no genera multa.</li>
                            <li>No entra al reparto del interés. Al socio no se le explica: recibe la confirmación de pago de siempre.</li>
                        </ul>
                    </div>
                </CapitalDialog>
            )}
        </>
    );
}
