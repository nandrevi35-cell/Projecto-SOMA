"use client";

import { X, Users, ArrowLeft, Loader2, Upload, MessageCircle, ZoomIn, AlertTriangle, PiggyBank } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { RECEIPT_COLORS } from './paymentPanelShared';
import type { ExtractedReceiptData, PendingReceiptDetail, PaymentAllocation } from './paymentPanelShared';

export function PaymentPanelHeader({
  activeFamilyBreakdown,
  activeIntakeId,
  activeReceiptColor,
  applyReceipt,
  clearActiveReceipt,
  handleClose,
  intakeId,
  isLoadingPendingReceipt,
  manualAmount,
  pendingReceipts,
  receiptData,
  receiptDateWarning,
  receiptAmountWarning,
  onPayWithSavings,
  receiptImage,
  selectedMemberId,
  setAllocations,
  setDismissTargetIntakeId,
  setEditingFeeId,
  setManualAmount,
  setPendingReceipts,
  setSelectedMemberId,
  setShowImageLightbox,
  setShowReceiptModal,
}: {
  activeFamilyBreakdown: { leaderCurrent: number; familyCurrent: number; unassigned: number; } | undefined;
  activeIntakeId: string | null;
  activeReceiptColor: { dot: string; ring: string; border: string; bg: string; text: string; } | null;
  applyReceipt: (item: PendingReceiptDetail) => void;
  clearActiveReceipt: () => void;
  handleClose: () => void;
  intakeId: string | null;
  isLoadingPendingReceipt: boolean;
  manualAmount: string;
  pendingReceipts: PendingReceiptDetail[];
  receiptData: ExtractedReceiptData | null;
  receiptDateWarning: string | null;
  receiptAmountWarning?: string | null;
  /** «Pagar con ahorro»: solo llega desde diciembre (docs/pagar-con-ahorro.md). */
  onPayWithSavings?: () => void;
  receiptImage: string | null;
  selectedMemberId: string | null;
  setAllocations: Dispatch<SetStateAction<Record<string, PaymentAllocation>>>;
  setDismissTargetIntakeId: Dispatch<SetStateAction<string | null>>;
  setEditingFeeId: Dispatch<SetStateAction<string | null>>;
  setManualAmount: Dispatch<SetStateAction<string>>;
  setPendingReceipts: Dispatch<SetStateAction<PendingReceiptDetail[]>>;
  setSelectedMemberId: Dispatch<SetStateAction<string | null>>;
  setShowImageLightbox: Dispatch<SetStateAction<boolean>>;
  setShowReceiptModal: Dispatch<SetStateAction<boolean>>;
}) {
  return (
    <div className="border-b border-slate-100 bg-gradient-to-r from-emerald-50 to-white px-3 pb-3 pt-2 sm:p-6">
        <div className="flex items-center justify-between mb-2 sm:mb-4">
            <div className="flex min-w-0 items-center gap-3">
                {selectedMemberId && (
                    <button
                        onClick={() => { setSelectedMemberId(null); setEditingFeeId(null); clearActiveReceipt(); setPendingReceipts([]); }}
                        aria-label="Volver"
                        className="flex h-11 w-11 items-center justify-center hover:bg-white rounded-lg transition-colors"
                    >
                        <ArrowLeft className="w-5 h-5 text-slate-500" />
                    </button>
                )}
                <h2 className="text-lg font-black text-slate-900 sm:text-xl">
                    {selectedMemberId ? 'Deudas Pendientes' : 'Seleccionar Miembro'}
                </h2>
            </div>
            <button onClick={handleClose} aria-label="Cerrar" className="flex h-11 w-11 items-center justify-center hover:bg-white rounded-xl transition-colors">
                <X className="w-5 h-5 text-slate-400" />
            </button>
        </div>

        {/* Comprobantes pendientes de este miembro (si hay más de uno) */}
        {selectedMemberId && pendingReceipts.length > 1 && (
            <div className="flex items-center gap-2 flex-wrap mb-3">
                {pendingReceipts.map((r, idx) => {
                    const color = RECEIPT_COLORS[idx % RECEIPT_COLORS.length];
                    const isActive = r.intakeId === activeIntakeId;
                    return (
                        <div
                            key={r.intakeId}
                            className={`flex items-center gap-1.5 pl-1 pr-1.5 py-1 rounded-lg border text-xs font-bold transition-all ${isActive ? `${color.bg} ${color.border} ${color.text} ring-2 ${color.ring}` : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'}`}
                        >
                            <button type="button" onClick={() => applyReceipt(r)} className="flex items-center gap-1.5 px-1.5 py-0.5">
                                <span className={`w-2 h-2 rounded-full shrink-0 ${color.dot}`} />
                                ${r.parsed.amount !== null ? r.parsed.amount.toFixed(2) : '—'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setDismissTargetIntakeId(r.intakeId)}
                                className="opacity-50 hover:opacity-100 hover:text-rose-600 transition-opacity"
                                title="Descartar comprobante"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </div>
                    );
                })}
            </div>
        )}

        {/* Receipt mini-summary */}
        {selectedMemberId && (
            <div className={`flex flex-wrap items-center gap-3 rounded-xl border bg-white px-3 py-3 sm:gap-4 sm:px-5 ${activeReceiptColor ? activeReceiptColor.border : 'border-emerald-100'}`}>
                {isLoadingPendingReceipt ? (
                    <div className="flex items-center gap-2 text-slate-400 text-sm font-bold py-1">
                        <Loader2 className="w-4 h-4 animate-spin" /> Buscando comprobante de WhatsApp...
                    </div>
                ) : receiptData ? (
                    <>
                        {receiptImage && (
                            <button
                                type="button"
                                onClick={() => setShowImageLightbox(true)}
                                className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200 shrink-0 group/thumb"
                                title="Ver comprobante completo"
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={receiptImage} alt="Comprobante" className="w-full h-full object-cover" />
                                <div className="absolute inset-0 bg-black/0 group-hover/thumb:bg-black/40 flex items-center justify-center transition-all">
                                    <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover/thumb:opacity-100 transition-opacity" />
                                </div>
                            </button>
                        )}
                        <div className="min-w-0">
                            <span className="text-xs text-slate-400 font-bold">Comprobante</span>
                            <p className="break-all text-base font-black text-slate-800">{receiptData.transactionId || '—'}</p>
                        </div>
                        <div className="w-px h-10 bg-slate-100" />
                        <div>
                            <span className="text-xs text-slate-400 font-bold">Monto</span>
                            {receiptData.amount !== undefined ? (
                                <p className="text-emerald-700 font-black text-base">${receiptData.amount.toFixed(2)}</p>
                            ) : (
                                <div className="relative mt-0.5 w-24">
                                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-bold">$</span>
                                    <input
                                        type="number"
                                        value={manualAmount}
                                        onChange={(event) => {
                                            setManualAmount(event.target.value);
                                            setAllocations({});
                                        }}
                                        min="0.01"
                                        step="0.01"
                                        inputMode="decimal"
                                        placeholder="0.00"
                                        aria-label="Monto del comprobante"
                                        className="w-full rounded-lg border border-amber-300 bg-amber-50 py-1 pl-6 pr-2 text-sm font-black text-slate-800 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/15"
                                    />
                                </div>
                            )}
                        </div>
                        <div className="w-px h-10 bg-slate-100" />
                        <div className="flex-1 min-w-0">
                            <span className="text-xs text-slate-400 font-bold">Origen</span>
                            <p className="text-slate-700 font-bold text-base truncate">{receiptData.originName || '—'}</p>
                        </div>
                        {intakeId && (
                            <div className="flex items-center gap-1.5 shrink-0">
                                <div className="flex items-center gap-1 text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full text-xs font-bold">
                                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setDismissTargetIntakeId(intakeId)}
                                    className="p-1.5 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-full transition-colors"
                                    title="Descartar comprobante"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        )}
                    </>
                ) : (
                    <div className="flex w-full flex-wrap items-end justify-between gap-3">
                        <label className="flex-1 min-w-0">
                            <span className="block text-xs text-slate-500 font-bold mb-1">Monto recibido</span>
                            <div className="relative max-w-48">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">$</span>
                                <input
                                    type="number"
                                    value={manualAmount}
                                    onChange={(event) => {
                                        setManualAmount(event.target.value);
                                        setAllocations({});
                                        setEditingFeeId(null);
                                    }}
                                    min="0.01"
                                    step="0.01"
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-7 pr-3 text-base sm:text-sm font-black text-slate-800 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/15"
                                />
                            </div>
                            <span className="block text-[11px] text-slate-400 font-medium mt-1">Ingresa el valor antes de seleccionar los cargos.</span>
                        </label>
                        <button
                            onClick={() => setShowReceiptModal(true)}
                            className="flex min-h-11 items-center gap-2 px-4 py-2 bg-slate-800 text-white text-sm sm:text-xs font-bold rounded-xl hover:bg-slate-900 transition-colors shrink-0"
                        >
                            <Upload className="w-3.5 h-3.5" /> Subir comprobante
                        </button>
                        {onPayWithSavings && (
                            <button
                                type="button"
                                onClick={onPayWithSavings}
                                className="flex min-h-11 items-center gap-2 px-4 py-2 bg-[#FBF7EC] text-[#6B5414] ring-1 ring-[#C9A24A]/50 text-sm sm:text-xs font-bold rounded-xl hover:bg-[#F5ECD3] transition-colors shrink-0"
                            >
                                <PiggyBank className="w-3.5 h-3.5" /> Pagar con ahorro
                            </button>
                        )}
                    </div>
                )}
            </div>
        )}

        {selectedMemberId && receiptAmountWarning && (
            <div role="alert" className="flex items-center gap-2 mt-2 px-4 py-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {receiptAmountWarning}
            </div>
        )}
        {selectedMemberId && receiptDateWarning && (
            <div className="flex items-center gap-2 mt-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-700 text-xs font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {receiptDateWarning}
            </div>
        )}
        {selectedMemberId && activeFamilyBreakdown && (
            <section aria-label="Distribución familiar sugerida" className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
                <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                        <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">Propuesta familiar · cargos actuales</p>
                        <p className="mt-0.5 text-xs text-slate-600">El excedente no se adelanta a meses futuros del remitente.</p>
                    </div>
                    <Users className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {([
                        ['Remitente hoy', activeFamilyBreakdown.leaderCurrent, 'text-slate-900'],
                        ['Familia hoy', activeFamilyBreakdown.familyCurrent, 'text-emerald-700'],
                        ['Sin asignar', activeFamilyBreakdown.unassigned, activeFamilyBreakdown.unassigned > 0 ? 'text-amber-700' : 'text-slate-500'],
                    ] as const).map(([label, value, tone]) => (
                        <div key={label} className="flex items-baseline justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:block">
                            <span className="text-[11px] font-bold text-slate-500">{label}</span>
                            <span className={`block font-black tabular-nums ${tone}`}>${value.toFixed(2)}</span>
                        </div>
                    ))}
                </div>
                {activeFamilyBreakdown.unassigned > 0 && (
                    <p className="mt-2 text-xs font-semibold text-amber-800">La porción familiar no tiene una asignación única. Revisa los cargos antes de registrar el pago.</p>
                )}
            </section>
        )}
    </div>
  );
}
