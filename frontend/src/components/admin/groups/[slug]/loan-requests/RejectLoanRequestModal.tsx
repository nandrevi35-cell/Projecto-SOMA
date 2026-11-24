import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { XCircle, X } from 'lucide-react';
import { formatMemberName } from '@/lib/memberName';
import { AdminLoanRequest, monthsLabel } from '@/lib/loanRequests';

interface Props {
    request: AdminLoanRequest;
    onClose: () => void;
    onReject: (request: AdminLoanRequest, reason: string) => Promise<boolean>;
}

// Rechazar exige un motivo: se guarda en la solicitud y se le envía al socio por WhatsApp.
export default function RejectLoanRequestModal({ request, onClose, onReject }: Props) {
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);
    const valid = reason.trim().length >= 3;

    const submit = async () => {
        if (!valid || saving) return;
        setSaving(true);
        const ok = await onReject(request, reason);
        setSaving(false);
        if (ok) onClose();
    };

    return createPortal(
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/40 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
            <div className="w-full max-w-lg overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="reject-loan-title">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                    <div>
                        <h3 id="reject-loan-title" className="text-lg font-black tracking-tight text-slate-800">Rechazar solicitud</h3>
                        <p className="text-sm font-medium text-slate-500">
                            <span className="capitalize">{formatMemberName(request).toLowerCase()}</span> · ${Number(request.amount).toFixed(2)} a {monthsLabel(request.term_months)}
                        </p>
                    </div>
                    <button onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-50" aria-label="Cerrar"><X className="h-5 w-5" /></button>
                </div>
                <div className="space-y-2 p-5">
                    <label htmlFor="reject-reason" className="block text-[10px] font-black uppercase tracking-widest text-slate-400">Motivo (lo recibe el socio)</label>
                    <textarea id="reject-reason" rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value.slice(0, 500))}
                        placeholder="Ej.: el fondo no alcanza este mes; vuelve a pedirlo en diciembre."
                        className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10" />
                    <p className="text-[11px] font-medium text-slate-400">No se registra ningún préstamo. El socio podrá enviar otra solicitud.</p>
                </div>
                <div className="flex justify-end gap-3 border-t border-slate-100 px-5 py-4">
                    <button onClick={onClose} className="rounded-xl px-5 py-2.5 text-xs font-black text-slate-500 hover:bg-slate-50">CANCELAR</button>
                    <button onClick={submit} disabled={!valid || saving}
                        className="flex items-center gap-2 rounded-xl bg-rose-600 px-6 py-2.5 text-xs font-black text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50">
                        <XCircle className="h-4 w-4" /> {saving ? 'Rechazando…' : 'Rechazar'}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
