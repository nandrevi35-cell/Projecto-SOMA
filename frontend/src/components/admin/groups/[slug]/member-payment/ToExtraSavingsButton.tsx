'use client';

import { useState } from 'react';
import { PiggyBank } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage, extraSavingsDepositPayload } from '@/lib/apiPayloads';
import { money } from '@/lib/capitalBooks';
import { CapitalDialog, primaryButton, secondaryButton } from '@/components/capital/visuals';
import type { ExtractedReceiptData } from './paymentPanelShared';

/**
 * "Pasar a ahorro extra" (docs/ahorro-extra.md §4.4): un comprobante de WhatsApp que no se
 * registró solo se guarda completo como depósito de ahorro extra del socio. Mismas reglas que
 * un depósito del admin (mínimo, fechas, pausa); el comprobante queda resuelto y al socio le
 * llega la confirmación de siempre, que dice "ahorro extra".
 */
export default function ToExtraSavingsButton({ groupId, userId, intakeId, receipt, amount, minDeposit, onDone }: {
    groupId: string;
    userId: string;
    intakeId: string;
    receipt: ExtractedReceiptData | null;
    amount: number;
    minDeposit: number;
    onDone: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const receiptDay = /^\d{4}-\d{2}-\d{2}$/.test(receipt?.date ?? '') ? receipt!.date : '';
    // Si el banco no trae fecha, el admin la pone (por defecto, hoy en Ecuador).
    const [day, setDay] = useState(receiptDay || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date()));
    const validDay = /^\d{4}-\d{2}-\d{2}$/.test(day);
    const valid = amount >= minDeposit && validDay;

    async function submit() {
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/extra-savings/group/${groupId}/deposits`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(extraSavingsDepositPayload({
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
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo pasar a ahorro extra'));
            toast.success('Registrado como ahorro extra');
            setOpen(false);
            onDone();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo pasar a ahorro extra');
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <button type="button" onClick={() => setOpen(true)}
                className="flex min-h-11 w-full items-center justify-center gap-2 border-b border-[#BFD0EA] bg-[#E9EFF8] px-4 text-sm font-bold text-[#1B3B6E] hover:bg-[#DCE6F5]">
                <PiggyBank className="h-4 w-4" aria-hidden="true" /> Pasar a ahorro extra
            </button>
            {open && (
                <CapitalDialog title="Pasar a ahorro extra" subtitle="Todo el comprobante se guarda como depósito; no se aplica a ningún cargo." onClose={() => setOpen(false)} busy={busy}
                    footer={<><button type="button" className={secondaryButton} onClick={() => setOpen(false)} disabled={busy}>Cancelar</button>
                        <button type="button" className={primaryButton} onClick={submit} disabled={busy || !valid}>{busy ? 'Guardando…' : `Guardar ${money(amount)}`}</button></>}>
                    <div className="flex flex-col gap-3 text-sm">
                        <div className="rounded-[22px] bg-white p-4">
                            <p className="text-xs font-bold uppercase tracking-wide text-[#4B5A50]">Depósito</p>
                            <p className="font-display text-3xl font-extrabold">{money(amount)}</p>
                            <p className="mt-1 text-[#4B5A50]">{[receipt?.bankName, receipt?.transactionId && `N.º ${receipt.transactionId}`, receipt?.date].filter(Boolean).join(' · ') || 'Sin datos del banco'}</p>
                        </div>
                        <label className="flex flex-col gap-1 font-semibold text-[#1F2A22]">
                            Fecha del depósito
                            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} disabled={busy || Boolean(receiptDay)}
                                className="min-h-11 rounded-2xl border border-[#D8DDD3] bg-white px-3 text-base font-normal disabled:opacity-70" />
                            {receiptDay && <span className="text-xs font-normal text-[#4B5A50]">La del comprobante.</span>}
                        </label>
                        {amount < minDeposit && <p role="alert" className="rounded-2xl bg-[#FCE8EC] p-3 text-[#7F1730]">El depósito mínimo de ahorro extra es {money(minDeposit)}.</p>}
                        <p className="text-[#4B5A50]">Si el socio tiene cuotas atrasadas, quizá prefieras aplicar este dinero primero a su deuda.</p>
                    </div>
                </CapitalDialog>
            )}
        </>
    );
}
