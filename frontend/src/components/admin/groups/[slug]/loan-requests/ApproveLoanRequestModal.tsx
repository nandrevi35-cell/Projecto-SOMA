import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X, AlertTriangle } from 'lucide-react';
import { formatMemberName } from '@/lib/memberName';
import { buildLoanSchedule, maxLoanTermForCycle, periodShortLabel } from '@/lib/loanSchedule';
import { AdminLoanRequest, LoanGroupConfig, monthsLabel } from '@/lib/loanRequests';

interface Props {
    request: AdminLoanRequest;
    onClose: () => void;
    groupConfig: LoanGroupConfig;
    liquidity: { availableLiquidity: number };
    currentTime: Date;
    cycleYear?: number;
    onApprove: (request: AdminLoanRequest, form: { amount: number; termMonths: number; note: string }) => Promise<boolean>;
}

const money = (n: number) => `$${(Number(n) || 0).toFixed(2)}`;

// Aprobar una solicitud: prellenado con lo que pidió el socio; la administración puede bajar
// el monto o cambiar el plazo. El préstamo lo crea el backend con las mismas reglas que
// "Generar préstamo" (ciclo, cuotas sin cruzarse, monto máximo). Si supera la liquidez se
// advierte y hay que confirmarlo, igual que al crear un préstamo a mano. Se monta una vez por
// solicitud (key = id), así el formulario arranca con lo que pidió el socio.
export default function ApproveLoanRequestModal({ request, onClose, groupConfig, liquidity, currentTime, cycleYear, onApprove }: Props) {
    const [amount, setAmount] = useState(() => String(request.amount));
    const [term, setTerm] = useState(request.term_months);
    const [note, setNote] = useState('');
    const [overLiquidityOk, setOverLiquidityOk] = useState(false);
    const [saving, setSaving] = useState(false);

    const rate = Number(groupConfig?.loans?.interestRate || 0);
    const maxAmount = Number(groupConfig?.loans?.maxAmount || 0);
    const maxTerm = Math.min(12, maxLoanTermForCycle(cycleYear, currentTime));
    const amountN = Number(amount);
    const schedule = useMemo(
        () => buildLoanSchedule({ amount: amountN, ratePercent: rate, termMonths: term, from: currentTime }),
        [amountN, rate, term, currentTime],
    );

    const amountError = !(amountN >= 1) ? 'El monto mínimo es $1.00.'
        : maxAmount > 0 && amountN > maxAmount ? `El máximo por préstamo es ${money(maxAmount)}.`
            : !/^\d+(\.\d{1,2})?$/.test(amount.trim()) ? 'Usa como máximo dos decimales.'
                : '';
    const termError = maxTerm <= 0 ? `El grupo cierra en diciembre de ${cycleYear}: ya no quedan meses para cobrar cuotas.`
        : term > maxTerm ? `El plazo máximo hoy es ${monthsLabel(maxTerm)} (el grupo cierra en diciembre).` : '';
    const overLiquidity = amountN > liquidity.availableLiquidity;
    const changes = [
        amountN !== Number(request.amount) ? `monto ${money(request.amount)} → ${money(amountN)}` : null,
        term !== request.term_months ? `plazo ${monthsLabel(request.term_months)} → ${monthsLabel(term)}` : null,
        rate !== Number(request.interest_rate) ? `interés ${request.interest_rate}% → ${rate}% (cambió la configuración)` : null,
    ].filter(Boolean) as string[];
    const canApprove = !amountError && !termError && (!overLiquidity || overLiquidityOk) && !saving;

    const submit = async () => {
        if (!canApprove) return;
        setSaving(true);
        const ok = await onApprove(request, { amount: amountN, termMonths: term, note });
        setSaving(false);
        if (ok) onClose();
    };

    return createPortal(
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/40 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
            <div className="flex max-h-[95dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="approve-loan-title">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
                    <div>
                        <h3 id="approve-loan-title" className="text-lg font-black tracking-tight text-slate-800">Aprobar solicitud</h3>
                        <p className="text-sm font-medium capitalize text-slate-500">{formatMemberName(request).toLowerCase()}</p>
                    </div>
                    <button onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-50 hover:text-slate-600" aria-label="Cerrar"><X className="h-5 w-5" /></button>
                </div>

                <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto bg-slate-50/50 p-5 sm:p-6 lg:grid-cols-5">
                    <div className="space-y-4 lg:col-span-2">
                        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Pidió</p>
                            <p className="mt-1 font-black text-slate-800">{money(request.amount)} a {monthsLabel(request.term_months)}</p>
                            {request.reason && <p className="mt-1 text-slate-500">Para: {request.reason}</p>}
                        </div>

                        <div>
                            <label htmlFor="approve-amount" className="mb-1.5 block text-[10px] font-black uppercase tracking-widest text-slate-400">Monto a prestar</label>
                            <input id="approve-amount" type="number" step="0.01" min="1" value={amount} onChange={(e) => setAmount(e.target.value)}
                                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-2xl font-black text-slate-800 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10" />
                            {amountError && <p className="mt-1 text-xs font-bold text-rose-600">{amountError}</p>}
                        </div>

                        <div>
                            <div className="mb-1.5 flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Plazo</span>
                                <span className="rounded border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-500">{rate}% mensual</span>
                            </div>
                            <div className="grid grid-cols-6 gap-1.5">
                                {Array.from({ length: Math.max(maxTerm, 0) }, (_, i) => i + 1).map((m) => (
                                    <button key={m} type="button" onClick={() => setTerm(m)}
                                        className={`rounded-lg border py-1.5 text-sm font-black transition ${term === m ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-300'}`}>
                                        {m}
                                    </button>
                                ))}
                            </div>
                            {termError && <p className="mt-1 text-xs font-bold text-rose-600">{termError}</p>}
                        </div>

                        <div>
                            <label htmlFor="approve-note" className="mb-1.5 block text-[10px] font-black uppercase tracking-widest text-slate-400">Nota para el socio (opcional)</label>
                            <textarea id="approve-note" rows={2} value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))}
                                placeholder={changes.length ? 'Ej.: es lo que hay disponible este mes' : ''}
                                className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500" />
                            <p className="mt-1 text-[11px] font-medium text-slate-400">
                                {changes.length ? 'Se envía junto con el aviso de los cambios.' : 'Sin cambios, la nota queda en la solicitud y al socio le llega el plan de pago.'}
                            </p>
                        </div>
                    </div>

                    <div className="space-y-4 lg:col-span-3">
                        <div className={`rounded-2xl border p-4 ${overLiquidity ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'}`}>
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Liquidez disponible</span>
                                <span className={`text-lg font-black ${overLiquidity ? 'text-amber-700' : 'text-emerald-700'}`}>{money(liquidity.availableLiquidity)}</span>
                            </div>
                            {overLiquidity && (
                                <label className="mt-2 flex items-start gap-2 text-sm font-bold text-amber-800">
                                    <input type="checkbox" checked={overLiquidityOk} onChange={(e) => setOverLiquidityOk(e.target.checked)} className="mt-0.5" />
                                    <span><AlertTriangle className="mr-1 inline h-4 w-4" />El monto supera la liquidez disponible. Aprobar de todas formas.</span>
                                </label>
                            )}
                        </div>

                        {changes.length > 0 && (
                            <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-sm font-bold text-indigo-800">
                                Cambios respecto a lo pedido: {changes.join('; ')}. El socio recibe un aviso explicándolos antes del plan de pago.
                            </div>
                        )}

                        {schedule.rows.length > 0 && !amountError && !termError && (
                            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                                    <span className="text-xs font-black uppercase tracking-widest text-slate-500">Plan de pago</span>
                                    <span className="text-sm font-black text-slate-800">Total {money(schedule.total)}</span>
                                </div>
                                <table className="w-full text-xs">
                                    <thead className="bg-slate-50 text-[9px] font-black uppercase tracking-widest text-slate-400">
                                        <tr><th className="px-4 py-2 text-left">Mes</th><th className="px-4 py-2 text-right">Capital</th><th className="px-4 py-2 text-right">Interés</th><th className="px-4 py-2 text-right">Cuota</th></tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50 tabular-nums">
                                        {schedule.rows.map((row) => (
                                            <tr key={row.n}>
                                                <td className="px-4 py-2 font-bold text-slate-500">{periodShortLabel(row.period)}</td>
                                                <td className="px-4 py-2 text-right text-slate-500">{money(row.capital)}</td>
                                                <td className="px-4 py-2 text-right text-slate-500">{money(row.interest)}</td>
                                                <td className="px-4 py-2 text-right font-black text-slate-900">{money(row.total)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex items-center justify-end gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-6">
                    <button onClick={onClose} className="rounded-xl px-5 py-2.5 text-xs font-black text-slate-500 hover:bg-slate-50 hover:text-slate-800">CANCELAR</button>
                    <button onClick={submit} disabled={!canApprove}
                        className="flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-xs font-black text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none">
                        <CheckCircle2 className="h-4 w-4" /> {saving ? 'Aprobando…' : changes.length ? 'Aprobar con cambios' : 'Aprobar y crear préstamo'}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
