"use client";

import { Check } from 'lucide-react';
import { CONCEPTS, fmtMoney2, type LoanView } from '@/lib/memberFinance';
import { longDay, ecuadorDay, summarizeLoan } from '@/lib/memberPanel';
import { Card, Eyebrow } from './ui';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const monthOf = (period: string) => MONTHS[Number(period.split('-')[1]) - 1] ?? period;
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** Préstamo: avance del capital y las cuotas como línea de tiempo (sin tabla que desborde). */
export default function LoanDetail({ loan, today, createdAt }: { loan: LoanView; today: string; createdAt?: string }) {
    const s = summarizeLoan(loan);
    const first = loan.installments[0];
    const perInstallment = first ? first.totalAmt : 0;
    return (
        <Card>
            <div className="flex items-center justify-between gap-3">
                <Eyebrow>{createdAt ? `Préstamo de ${monthOf(ecuadorDay(createdAt).slice(0, 7))}` : 'Préstamo'}</Eyebrow>
                {s.overdueInstallments > 0
                    ? <span className="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-black text-rose-700">Cuota atrasada</span>
                    : s.installmentsLeft === 0
                        ? <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-black text-emerald-700">Pagado</span>
                        : <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-black text-blue-700">Al día</span>}
            </div>
            <p className="mt-1 font-mono text-4xl font-black tracking-tight text-slate-900">{fmtMoney2(loan.original)}</p>
            <p className="text-sm text-slate-600">
                {loan.rate} % de interés al mes · {loan.term} {loan.term === 1 ? 'cuota' : 'cuotas'}{perInstallment > 0 ? ` de ${fmtMoney2(perInstallment)}` : ''}
                {loan.notes ? ` · ${loan.notes}` : ''}
            </p>

            <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-100">
                <div className="grow-in h-full rounded-full" style={{ width: `${loan.progress}%`, background: CONCEPTS.capital.color }} />
            </div>
            <div className="mt-1.5 flex justify-between text-sm text-slate-600">
                <span>Capital devuelto <b className="font-mono text-slate-900">{fmtMoney2(loan.capitalPaid)}</b></span>
                <span>Falta <b className="font-mono text-slate-900">{fmtMoney2(s.capitalLeft)}</b></span>
            </div>
            {s.interestLeft > 0 && <p className="mt-1 text-sm text-slate-500">Más {fmtMoney2(s.interestLeft)} de interés en las cuotas que faltan.</p>}

            <ol className="mt-5 space-y-1" aria-label="Cuotas del préstamo">
                {loan.installments.map((inst, index) => {
                    const paid = inst.status === 'paid';
                    const overdue = inst.status === 'overdue';
                    const fine = [inst.capital, inst.interest, inst.combined].reduce((sum, c) => sum + (c?.fine || 0), 0);
                    const dueDay = ecuadorDay(inst.due_date);
                    let detail: string;
                    if (paid) detail = `${fmtMoney2(inst.totalAmt)} · pagada`;
                    else if (overdue) detail = `${fmtMoney2(inst.totalPending)} · atrasada${fine > 0 ? ` (incluye ${fmtMoney2(fine)} de multa)` : ''}`;
                    else if (inst.status === 'partial') detail = `Falta ${fmtMoney2(inst.totalPending)} de ${fmtMoney2(inst.totalAmt)} · vence el ${longDay(dueDay, today)}`;
                    else detail = `${fmtMoney2(inst.totalAmt)} · vence el ${longDay(dueDay, today)}`;
                    return (
                        <li key={inst.period} className="flex items-center gap-3 py-1.5">
                            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black ${paid ? 'bg-emerald-100 text-emerald-700' : overdue ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>
                                {paid ? <Check className="h-4 w-4" aria-label="Pagada" /> : index + 1}
                            </span>
                            <div className="min-w-0">
                                <p className={`font-bold ${paid ? 'text-slate-600' : 'text-slate-900'}`}>{cap(monthOf(inst.period))}</p>
                                <p className={`text-sm ${overdue ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                                    {detail}
                                    {inst.capitalAmt > 0 && inst.interestAmt > 0 && !paid && <span className="block text-slate-500">Capital {fmtMoney2(inst.capitalAmt)} + interés {fmtMoney2(inst.interestAmt)}</span>}
                                </p>
                            </div>
                        </li>
                    );
                })}
            </ol>
        </Card>
    );
}
