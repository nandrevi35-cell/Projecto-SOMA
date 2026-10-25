"use client";

import { DollarSign, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Fee } from '@/app/admin/groups/[slug]/types';
import { calculateFine } from '@/utils/financialUtils';
import { distributeVirtualAllocation } from '@/lib/paymentAllocation';
import type { Dispatch, SetStateAction } from 'react';
import type { ExtractedReceiptData, PendingReceiptDetail, PaymentAllocation } from './paymentPanelShared';

export function PaymentPanelFooter({
  allocations,
  currentPeriod,
  currentTime,
  fees,
  getFineBaseAmount,
  groupConfig,
  groupId,
  handleClose,
  intakeId,
  isSubmitting,
  loadPendingReceipts,
  onPaymentComplete,
  receiptData,
  selectedMemberId,
  setIsSubmitting,
  totalAllocated,
}: {
  allocations: Record<string, PaymentAllocation>;
  currentPeriod: string;
  currentTime: Date;
  fees: Fee[];
  getFineBaseAmount: (fee: Fee) => number;
  groupConfig: unknown;
  groupId: string | undefined;
  handleClose: () => void;
  intakeId: string | null;
  isSubmitting: boolean;
  loadPendingReceipts: (memberId: string) => Promise<PendingReceiptDetail[]>;
  onPaymentComplete: ((keepOpen?: boolean) => void) | undefined;
  receiptData: ExtractedReceiptData | null;
  selectedMemberId: string;
  setIsSubmitting: Dispatch<SetStateAction<boolean>>;
  totalAllocated: number;
}) {
  return (
    <div className="p-6 border-t border-slate-100 bg-slate-50/50">
        <button
            onClick={async () => {
                if (!groupId) {
                    toast.error('Error de configuración: falta ID del grupo');
                    return;
                }
                setIsSubmitting(true);
                try {
                    const regularizationChargeIds = new Set<string>();
                    const chargeItems = Object.values(allocations).flatMap(alloc => {
                        if (alloc.feeId.startsWith('sum-agasajo|') || alloc.feeId.startsWith('sum-loan_capital|') || alloc.feeId.startsWith('sum-suspended-capital|')) {
                            const [kind, userId, displayPeriod] = alloc.feeId.split('|');
                            const isAgasajo = kind === 'sum-agasajo';
                            const isSuspendedRegularization = kind === 'sum-suspended-capital';
                            const currentMonth = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;
                            const underlying = fees.filter(f => {
                                const matchesType = isAgasajo
                                    ? (f.type === 'agasajo' || f.type === 'Agasajo')
                                    : f.type === 'loan_capital';
                                const appearsInDisplayPeriod = isSuspendedRegularization
                                    ? true
                                    : (f.period === displayPeriod || (displayPeriod === currentPeriod && displayPeriod === currentMonth && f.period <= currentMonth));
                                return f.user_id === userId && matchesType && f.status !== 'paid' && appearsInDisplayPeriod;
                            }).sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());

                            const distributed = distributeVirtualAllocation(
                                alloc.amount,
                                underlying.map(f => {
                                    const pendingBase = Number(f.amount) - (Number(f.paid_amount || 0) - Number(f.fine_amount || 0));
                                    const fine = isAgasajo
                                        ? calculateFine(getFineBaseAmount(f), new Date(f.due_date), f.type, f.rules_config ?? groupConfig, currentTime)
                                        : 0;
                                    return { id: f.id, pendingBase, fine };
                                }),
                            );
                            if (isSuspendedRegularization) distributed.forEach(item => regularizationChargeIds.add(item.id));
                            return distributed;
                        }

                        const originalFee = fees.find(f => f.id === alloc.feeId);
                        const liveFine = (originalFee?.type !== 'adminFee' && originalFee?.type !== 'loan_capital')
                            ? calculateFine(
                                getFineBaseAmount(originalFee || { amount: 0, type: 'fee' } as any),
                                new Date(originalFee?.due_date || new Date()),
                                originalFee?.type || 'fee',
                                originalFee?.rules_config ?? groupConfig,
                                currentTime
                            )
                            : 0;
                        const pendingBase = originalFee
                            ? Number(originalFee.amount) - (Number(originalFee.paid_amount || 0) - Number(originalFee.fine_amount || 0))
                            : alloc.amount;
                        const maxPayable = Math.max(0, pendingBase) + Math.max(0, liveFine);
                        const finalAmount = Math.min(alloc.amount, maxPayable);
                        const fine = Math.max(0, Math.min(liveFine, finalAmount - Math.max(0, pendingBase)));
                        return [{ id: alloc.feeId, amount: finalAmount, fine }];
                    });
                    const payload = {
                        charges: chargeItems,
                        voucherUrl: null, // Stop sending the base64 image
                        notes: JSON.stringify({
                            recordedAt: currentTime.toISOString(),
                            method: 'manual_allocation',
                            regularizationPeriod: regularizationChargeIds.size > 0 ? currentPeriod : undefined,
                            regularizationChargeIds: Array.from(regularizationChargeIds),
                        }),
                        paidAt: currentTime.toISOString(),
                        // OCR Fields
                        transactionId: receiptData?.transactionId,
                        originName: receiptData?.originName,
                        originAccount: receiptData?.originAccount,
                        destinationName: receiptData?.destinationName,
                        destinationAccount: receiptData?.destinationAccount,
                        bankName: receiptData?.bankName,
                        rawText: null,
                        groupId: groupId,
                        intakeId: intakeId ?? undefined,
                        receiptDate: receiptData?.date || undefined
                    };

                    const res = await fetch('/api/admin/charges/batch-pay', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload)
                    });

                    if (!res.ok) {
                        const data = await res.json().catch(() => null);
                        const fallback = res.status === 409
                            ? 'Este comprobante ya fue registrado anteriormente.'
                            : 'No se pudo procesar el pago.';
                        throw new Error(Array.isArray(data?.message) ? data.message.join(' ') : (data?.message || fallback));
                    }

                    // Si el pago venía de un comprobante de WhatsApp (intakeId), puede que
                    // el mismo miembro tenga OTRO comprobante todavía sin resolver -- se
                    // vuelve a pedir la lista al backend (no se reusa lo que ya teníamos en
                    // memoria) para que su asignación propuesta se recalcule contra los
                    // cargos recién actualizados, en vez de arriesgarse a ofrecer pagar dos
                    // veces el mismo cargo.
                    const remaining = intakeId && selectedMemberId
                        ? await loadPendingReceipts(selectedMemberId)
                        : [];

                    if (remaining.length > 0) {
                        toast.success(`Pago registrado. Queda${remaining.length > 1 ? 'n' : ''} ${remaining.length} comprobante${remaining.length > 1 ? 's' : ''} más por revisar de este miembro.`);
                        if (onPaymentComplete) onPaymentComplete(true);
                    } else {
                        toast.success('Pago registrado exitosamente');
                        if (onPaymentComplete) onPaymentComplete(false);
                        handleClose();
                    }

                } catch (error) {
                    console.error('Payment error:', error);
                    toast.error(error instanceof Error ? error.message : 'Error al registrar el pago');
                } finally {
                    setIsSubmitting(false);
                }
            }}
            disabled={totalAllocated <= 0 || isSubmitting}
            className="w-full py-4 bg-emerald-600 text-white font-black uppercase tracking-widest text-base rounded-2xl hover:bg-emerald-700 transition-all active:scale-[0.98] shadow-lg shadow-emerald-200 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
            {isSubmitting ? (
                <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Procesando...
                </>
            ) : (
                <>
                    <DollarSign className="w-5 h-5" />
                    Pagar ${totalAllocated.toFixed(2)}
                </>
            )}
        </button>
    </div>
  );
}
