'use client';

import React, { useState } from 'react';
import { X, MessageCircleOff } from 'lucide-react';

interface DismissReceiptModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (reason: string) => void;
    submitting?: boolean;
}

// Mismo patrón que el motivo de borrado de voucher (VoucherHistory.tsx, Fase 8E) --
// reemplaza el window.prompt() nativo (sin estilo, inconsistente con el resto del
// panel) usado antes tanto en PagosTab como en MemberPaymentPanel para descartar un
// comprobante detectado por error.
const DISMISS_REASON_OPTIONS = ['Comprobante duplicado', 'Comprobante ilegible', 'No corresponde a este grupo', 'Otro motivo'];

export default function DismissReceiptModal({ isOpen, onClose, onConfirm, submitting }: DismissReceiptModalProps) {
    const [reasonOption, setReasonOption] = useState(DISMISS_REASON_OPTIONS[0]);
    const [customReason, setCustomReason] = useState('');

    if (!isOpen) return null;

    const handleConfirm = () => {
        const reason = reasonOption === 'Otro motivo' ? (customReason.trim() || 'Otro motivo') : reasonOption;
        onConfirm(reason);
    };

    const handleClose = () => {
        setReasonOption(DISMISS_REASON_OPTIONS[0]);
        setCustomReason('');
        onClose();
    };

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-200" onClick={handleClose}>
            <div
                className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8 border border-white/20 animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between mb-6">
                    <div className="w-14 h-14 bg-indigo-50 rounded-full flex items-center justify-center text-indigo-500 ring-8 ring-indigo-50/50">
                        <MessageCircleOff className="w-7 h-7" />
                    </div>
                    <button onClick={handleClose} className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-all">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <h3 className="text-xl font-black text-slate-900 mb-2">Descartar comprobante</h3>
                <p className="text-slate-500 text-sm mb-6 leading-relaxed">
                    El comprobante deja de aparecer como pendiente. No se borra ningún pago -- si no hay ningún pago aplicado todavía, esto no afecta los cargos.
                </p>

                <div className="mb-6 text-left">
                    <label className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-2">Motivo</label>
                    <div className="grid grid-cols-2 gap-2 mb-2">
                        {DISMISS_REASON_OPTIONS.map((opt) => (
                            <button
                                key={opt}
                                type="button"
                                onClick={() => setReasonOption(opt)}
                                className={`px-3 py-2 rounded-xl text-xs font-bold text-left transition-all ${reasonOption === opt
                                    ? 'bg-indigo-500 text-white shadow-sm'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                            >
                                {opt}
                            </button>
                        ))}
                    </div>
                    {reasonOption === 'Otro motivo' && (
                        <input
                            type="text"
                            value={customReason}
                            onChange={(e) => setCustomReason(e.target.value)}
                            placeholder="Describí el motivo..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200"
                        />
                    )}
                </div>

                <div className="flex gap-4">
                    <button
                        onClick={handleClose}
                        disabled={submitting}
                        className="flex-1 py-4 bg-slate-100 text-slate-600 font-black rounded-2xl hover:bg-slate-200 transition-all active:scale-95 disabled:opacity-50"
                    >
                        CANCELAR
                    </button>
                    <button
                        onClick={handleConfirm}
                        disabled={submitting}
                        className="flex-1 py-4 bg-indigo-500 text-white font-black rounded-2xl hover:bg-indigo-600 shadow-xl shadow-indigo-200 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        {submitting ? (
                            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : 'DESCARTAR'}
                    </button>
                </div>
            </div>
        </div>
    );
}
