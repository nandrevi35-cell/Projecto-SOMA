"use client";

import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Banknote, X, Send } from 'lucide-react';
import { fmtMoney2 } from '@/lib/memberFinance';
import { buildLoanSchedule, periodShortLabel } from '@/lib/loanSchedule';
import type { LoanRequestEligibility } from '@/lib/loanRequests';
import { monthsLabel } from '@/lib/loanRequests';

interface Props {
    onClose: () => void;
    eligibility: LoanRequestEligibility;
    currentTime: Date;
    onSubmit: (form: { amount: number; termMonths: number; reason: string }) => Promise<void>;
}

// Formulario del socio: monto, plazo y motivo, con la vista previa del plan de pago que
// generaría el préstamo si se aprueba hoy tal cual (misma lógica que el backend). Se monta
// solo mientras está abierto, así cada apertura empieza en blanco.
export default function LoanRequestForm({ onClose, eligibility, currentTime, onSubmit }: Props) {
    const [amount, setAmount] = useState('');
    const [term, setTerm] = useState(1);
    const [reason, setReason] = useState('');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');

    const amountN = Number(amount);
    const schedule = useMemo(
        () => buildLoanSchedule({ amount: amountN, ratePercent: eligibility.interestRate, termMonths: term, from: currentTime }),
        [amountN, eligibility.interestRate, term, currentTime],
    );

    const { minAmount, maxAmount, maxTerm } = eligibility;
    const amountError = amount === '' ? ''
        : !(amountN >= minAmount) ? `El monto mínimo es ${fmtMoney2(minAmount)}.`
            : maxAmount > 0 && amountN > maxAmount ? `El máximo en este grupo es ${fmtMoney2(maxAmount)}.`
                : !/^\d+(\.\d{1,2})?$/.test(amount.trim()) ? 'Usa como máximo dos decimales.'
                    : '';
    const canSend = amount !== '' && !amountError && term >= 1 && term <= maxTerm && !sending;

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSend) return;
        setSending(true);
        setError('');
        try {
            await onSubmit({ amount: amountN, termMonths: term, reason });
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
        } finally {
            setSending(false);
        }
    };

    return createPortal(
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/40 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
            <form
                onSubmit={submit}
                onClick={(e) => e.stopPropagation()}
                className="animate-in fade-in slide-in-from-bottom-4 duration-300 flex max-h-[95dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
                aria-labelledby="loan-request-title"
            >
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-50 text-blue-600"><Banknote className="h-5 w-5" /></div>
                        <div>
                            <h2 id="loan-request-title" className="text-lg font-black tracking-tight text-slate-900">Solicitar un préstamo</h2>
                            <p className="text-xs font-bold text-slate-400">La administración la revisa y te responde por WhatsApp.</p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-50 hover:text-slate-600" aria-label="Cerrar">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
                    <div>
                        <label htmlFor="loan-amount" className="mb-1.5 block text-xs font-black uppercase tracking-widest text-slate-400">¿Cuánto necesitas?</label>
                        <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-black text-slate-400">$</span>
                            <input
                                id="loan-amount"
                                type="number"
                                inputMode="decimal"
                                min={minAmount}
                                max={maxAmount > 0 ? maxAmount : undefined}
                                step="0.01"
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                placeholder="0.00"
                                autoFocus
                                className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 pl-9 pr-4 text-2xl font-black text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                        </div>
                        <p className={`mt-1.5 text-xs font-bold ${amountError ? 'text-rose-600' : 'text-slate-400'}`}>
                            {amountError || (maxAmount > 0 ? `Entre ${fmtMoney2(minAmount)} y ${fmtMoney2(maxAmount)}.` : `Desde ${fmtMoney2(minAmount)}.`)}
                        </p>
                    </div>

                    <div>
                        <div className="mb-1.5 flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-widest text-slate-400">¿En cuántos meses lo pagas?</span>
                            <span className="rounded border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-600">{eligibility.interestRate}% mensual</span>
                        </div>
                        <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="Plazo en meses">
                            {Array.from({ length: maxTerm }, (_, i) => i + 1).map((m) => (
                                <button
                                    key={m}
                                    type="button"
                                    role="radio"
                                    aria-checked={term === m}
                                    onClick={() => setTerm(m)}
                                    className={`rounded-xl border py-2 text-sm font-black transition ${term === m ? 'border-indigo-600 bg-indigo-600 text-white shadow-md shadow-indigo-200' : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-600'}`}
                                >
                                    {m}
                                </button>
                            ))}
                        </div>
                        <p className="mt-1.5 text-xs font-bold text-slate-400">
                            Las cuotas empiezan en {periodShortLabel(eligibility.firstPeriod)} y vencen el día {eligibility.paymentDay} de cada mes. El grupo cierra en diciembre de {eligibility.cycleYear}, así que el plazo máximo hoy es {monthsLabel(maxTerm)}.
                        </p>
                    </div>

                    <div>
                        <label htmlFor="loan-reason" className="mb-1.5 block text-xs font-black uppercase tracking-widest text-slate-400">¿Para qué es? (opcional)</label>
                        <textarea
                            id="loan-reason"
                            value={reason}
                            onChange={(e) => setReason(e.target.value.slice(0, 500))}
                            rows={2}
                            placeholder="Ej.: arreglo de la casa, útiles escolares…"
                            className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10"
                        />
                    </div>

                    {schedule.rows.length > 0 && !amountError && (
                        <div className="overflow-hidden rounded-2xl border border-slate-200">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3">
                                <p className="text-xs font-black uppercase tracking-widest text-slate-500">Así pagarías si se aprueba</p>
                                <p className="text-sm font-black text-slate-900">Total {fmtMoney2(schedule.total)} <span className="font-bold text-slate-400">({fmtMoney2(schedule.totalInterest)} de interés)</span></p>
                            </div>
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                        <th className="px-4 py-2 text-left">Mes</th>
                                        <th className="px-4 py-2 text-right">Lo prestado</th>
                                        <th className="px-4 py-2 text-right">Interés</th>
                                        <th className="px-4 py-2 text-right">Cuota</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50 tabular-nums">
                                    {schedule.rows.map((row) => (
                                        <tr key={row.n}>
                                            <td className="px-4 py-2 font-bold text-slate-600">{periodShortLabel(row.period)}</td>
                                            <td className="px-4 py-2 text-right text-slate-500">{fmtMoney2(row.capital)}</td>
                                            <td className="px-4 py-2 text-right text-slate-500">{fmtMoney2(row.interest)}</td>
                                            <td className="px-4 py-2 text-right font-black text-slate-900">{fmtMoney2(row.total)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {error && <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">{error}</p>}
                </div>

                <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-5 py-4 sm:px-6">
                    <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-black text-slate-500 hover:bg-slate-50 hover:text-slate-800">Cancelar</button>
                    <button
                        type="submit"
                        disabled={!canSend}
                        className="flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-black text-white shadow-lg shadow-slate-900/20 transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
                    >
                        <Send className="h-4 w-4" /> {sending ? 'Enviando…' : 'Enviar solicitud'}
                    </button>
                </div>
            </form>
        </div>,
        document.body,
    );
}
