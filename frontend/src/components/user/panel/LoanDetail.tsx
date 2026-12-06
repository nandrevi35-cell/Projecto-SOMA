"use client";

import { Check } from 'lucide-react';
import { fmtMoney2, type LoanView } from '@/lib/memberFinance';
import { daysUntil, longDay, ecuadorDay, summarizeLoan } from '@/lib/memberPanel';
import { BigMoney, Card, Hero } from './ui';
import { ProgressRing } from './HomeCards';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const monthOf = (period: string) => MONTHS[Number(period.split('-')[1]) - 1] ?? period;
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const short = (period: string) => cap(monthOf(period).slice(0, 3));

type Installment = LoanView['installments'][number];

/** El camino de cuotas: pagadas con check, la atrasada en rojo, las que vienen vacías. */
function InstallmentPath({ installments }: { installments: Installment[] }) {
    const n = installments.length;
    const dense = n > 7;
    const doneUpTo = installments.reduce((last, inst, i) => (inst.status === 'paid' ? i : last), -1);
    const firstOpen = installments.findIndex((i) => i.status !== 'paid');
    const fill = n > 1 ? Math.max(0, doneUpTo + (firstOpen > doneUpTo ? 1 : 0)) / (n - 1) : 0;
    return (
        <div className="relative mt-3" aria-hidden="true">
            <div className="absolute inset-x-3.5 top-3.5 h-1 -translate-y-1/2 rounded-full bg-[#E4E1D6]">
                <div className="grow-in h-full rounded-full bg-[#1E4D2B]" style={{ width: `${fill * 100}%` }} />
            </div>
            <ol className="relative flex justify-between">
                {installments.map((inst, i) => {
                    const paid = inst.status === 'paid';
                    const overdue = inst.status === 'overdue';
                    const showLabel = !dense || i === 0 || i === n - 1 || i === firstOpen;
                    return (
                        <li key={inst.period} className="flex w-7 flex-col items-center">
                            <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold ${paid ? 'bg-[#1E4D2B] text-[#F6F5F0]' : overdue ? 'bg-[#C2412D] text-white' : 'border-[2.5px] border-[#C9C3B2] bg-white text-[#4B5A50]'}`}>
                                {paid ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : overdue ? '!' : i + 1}
                            </span>
                            <span className={`mt-1.5 whitespace-nowrap text-xs ${overdue ? 'font-bold text-[#8E2A1B]' : 'text-[#4B5A50]'} ${showLabel ? '' : 'invisible'}`}>{short(inst.period)}</span>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

/** Préstamo: anillo de capital devuelto, el camino de cuotas y las que faltan. */
export default function LoanDetail({ loan, today, createdAt }: { loan: LoanView; today: string; createdAt?: string }) {
    const s = summarizeLoan(loan);
    const first = loan.installments[0];
    const perInstallment = first ? first.totalAmt : 0;
    const open = loan.installments.filter((i) => i.status !== 'paid');
    const paidCount = loan.installments.length - open.length;
    return (
        <div className="space-y-3">
            <Hero>
                <div className="flex items-center gap-4">
                    <ProgressRing pct={loan.progress} size={124} stroke={13} track="rgba(246,245,240,0.16)" color="#C9A24A">
                        <span className="block font-display text-[28px] font-extrabold leading-none text-[#F6F5F0]">{Math.round(loan.progress)}%</span>
                        <span className="mt-1 block text-[11px] text-[#CFE0D2]">devuelto</span>
                    </ProgressRing>
                    <div className="min-w-0">
                        <p className="text-[11.5px] font-bold uppercase tracking-[0.1em] text-[#C9A24A]">{createdAt ? `Préstamo de ${monthOf(ecuadorDay(createdAt).slice(0, 7))}` : 'Préstamo'}</p>
                        <p className="mt-1.5"><BigMoney value={loan.original} className="text-[34px]" /></p>
                        <p className="mt-1.5 text-[13px] leading-snug text-[#CFE0D2]">
                            {s.installmentsLeft === 0
                                ? <>Ya lo devolviste completo.</>
                                : <>Te falta <b className="text-[#F6F5F0]">{fmtMoney2(s.capitalLeft)}</b> de capital{s.interestLeft > 0 && <><br />+ {fmtMoney2(s.interestLeft)} de interés</>}</>}
                        </p>
                    </div>
                </div>
                <p className="mt-3 border-t border-white/10 pt-3 text-[13px] text-[#CFE0D2]">
                    {loan.rate} % de interés al mes · {loan.term} {loan.term === 1 ? 'cuota' : 'cuotas'}{perInstallment > 0 ? ` de ${fmtMoney2(perInstallment)}` : ''}
                    {loan.notes ? ` · ${loan.notes}` : ''}
                </p>
            </Hero>

            <Card>
                <div className="flex items-baseline justify-between gap-2">
                    <p className="font-display text-lg font-extrabold text-[#13251A]">Tus {loan.installments.length} {loan.installments.length === 1 ? 'cuota' : 'cuotas'}</p>
                    <span className="text-[13px] text-[#4B5A50]">{paidCount} pagada{paidCount === 1 ? '' : 's'}</span>
                </div>
                <InstallmentPath installments={loan.installments} />

                {open.length === 0 ? (
                    <p className="mt-4 rounded-2xl bg-[#E7EFE6] px-3 py-2.5 text-sm font-bold text-[#1E4D2B]">Pagaste todas las cuotas.</p>
                ) : (
                    <ul className="mt-4 space-y-2" aria-label="Cuotas que faltan">
                        {open.map((inst) => {
                            const overdue = inst.status === 'overdue';
                            const fine = [inst.capital, inst.interest, inst.combined].reduce((sum, c) => sum + (c?.fine || 0), 0);
                            const dueDay = ecuadorDay(inst.due_date);
                            const days = overdue ? Math.max(0, -daysUntil(dueDay, today)) : 0;
                            let detail: string;
                            if (overdue) detail = `atrasada ${days} ${days === 1 ? 'día' : 'días'}${fine > 0 ? ` · incluye ${fmtMoney2(fine)} de multa` : ''}`;
                            else if (inst.status === 'partial') detail = `ya abonaste una parte de ${fmtMoney2(inst.totalAmt)} · vence el ${longDay(dueDay, today)}`;
                            else detail = `vence el ${longDay(dueDay, today)}`;
                            return (
                                <li key={inst.period} className={`flex items-center justify-between gap-3 rounded-2xl px-3 py-2.5 ${overdue ? 'bg-[#FBF1EE]' : 'border border-dashed border-[#D9D5C7]'}`}>
                                    <div className="min-w-0">
                                        <p className={`font-bold ${overdue ? 'text-[#7A2618]' : 'text-[#13251A]'}`}>Cuota de {monthOf(inst.period)}</p>
                                        <p className={`text-[13px] ${overdue ? 'font-bold text-[#C2412D]' : 'text-[#4B5A50]'}`}>{detail}</p>
                                        {inst.capitalAmt > 0 && inst.interestAmt > 0 && <p className="text-[13px] text-[#4B5A50]">Capital {fmtMoney2(inst.capitalAmt)} + interés {fmtMoney2(inst.interestAmt)}</p>}
                                    </div>
                                    <b className={`shrink-0 font-display text-lg font-extrabold ${overdue ? 'text-[#7A2618]' : 'text-[#13251A]'}`}>{fmtMoney2(inst.totalPending)}</b>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>
        </div>
    );
}
