"use client";

import Link from 'next/link';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { CONCEPTS, fmtMoney2, type LoanView, type StackedSavingsPoint } from '@/lib/memberFinance';
import { longDay, monthName, summarizeLoan, type DueSummary } from '@/lib/memberPanel';
import { Card, Eyebrow } from './ui';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Inicio: la respuesta a "¿cuánto debo y para cuándo?". */
export function DueCard({ due, today, pagosHref, onHowToPay }: { due: DueSummary; today: string; pagosHref: string; onHowToPay: () => void }) {
    const overdue = due.overdueTotal > 0;
    const next = due.next;
    return (
        <Card tone={overdue ? 'danger' : 'good'}>
            {overdue ? (
                <>
                    <Eyebrow className="!text-rose-600">Para ponerte al día</Eyebrow>
                    <p className="mt-1 font-mono text-4xl font-black tracking-tight text-slate-900">{fmtMoney2(due.overdueTotal)}</p>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        {plural(due.overdueCount, 'pago atrasado', 'pagos atrasados')}{due.overdueSince ? ` desde el ${longDay(due.overdueSince, today)}` : ''}.
                        {due.overdueFines > 0 && <> Incluye <b className="text-rose-600">{fmtMoney2(due.overdueFines)} de multas</b>, que suben cada día.</>}
                    </p>
                </>
            ) : (
                <>
                    <Eyebrow className="!text-emerald-700">Estás al día</Eyebrow>
                    <p className="mt-1 flex items-center gap-2 text-2xl font-black text-slate-900"><CheckCircle2 className="h-7 w-7 text-emerald-600" aria-hidden="true" />No tienes pagos atrasados</p>
                    {!next && <p className="mt-1 text-sm text-slate-600">Tampoco tienes pagos pendientes en este ciclo.</p>}
                </>
            )}
            {next && (
                <p className={`mt-3 text-sm text-slate-700 ${overdue ? 'border-t border-dashed border-rose-200 pt-3' : ''}`}>
                    {overdue ? 'Después: ' : 'Tu próximo pago: '}<b className="font-mono text-slate-900">{fmtMoney2(next.total)}</b> el {longDay(next.dueDay, today)}.
                </p>
            )}
            {(overdue || next) && (
                <div className="mt-4 grid grid-cols-2 gap-2">
                    <Link href={pagosHref} className="press flex min-h-12 items-center justify-center rounded-2xl bg-slate-900 px-3 text-sm font-black text-white">Ver qué pagar</Link>
                    <button type="button" onClick={onHowToPay} className="press min-h-12 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-black text-slate-900">Cómo pagar</button>
                </div>
            )}
        </Card>
    );
}

/** Inicio: cuánto llevo ahorrado, mes a mes, diferenciando cuota y agasajo. */
export function SavingsCard({ total, cuotas, agasajo, series }: { total: number; cuotas: number; agasajo: number; series: StackedSavingsPoint[] }) {
    const max = Math.max(1, ...series.map((p) => p.cuota + p.agasajo));
    return (
        <Card>
            <div className="flex items-center justify-between gap-3">
                <Eyebrow>Mi ahorro</Eyebrow>
                {series.length > 0 && <span className="text-sm text-slate-500">{series[0].label} – {series[series.length - 1].label}</span>}
            </div>
            <p className="mt-1 font-mono text-4xl font-black tracking-tight text-emerald-700">{fmtMoney2(total)}</p>
            {series.length > 0 && (
                <div className="mt-3 flex h-16 items-end gap-1" role="img" aria-label="Ahorro pagado por mes">
                    {series.map((p) => (
                        <div key={p.period} className="flex h-full flex-1 flex-col justify-end" title={`${p.label}: ${fmtMoney2(p.cuota + p.agasajo)}`}>
                            {p.agasajo > 0 && <span className="block rounded-t-md" style={{ height: `${(p.agasajo / max) * 100}%`, background: CONCEPTS.agasajo.color }} />}
                            {p.cuota > 0 && <span className={`block ${p.agasajo > 0 ? '' : 'rounded-t-md'}`} style={{ height: `${(p.cuota / max) * 100}%`, background: CONCEPTS.fee.color }} />}
                        </div>
                    ))}
                </div>
            )}
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: CONCEPTS.fee.color }} />Cuotas <b className="font-mono">{fmtMoney2(cuotas)}</b></span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: CONCEPTS.agasajo.color }} />Agasajo <b className="font-mono">{fmtMoney2(agasajo)}</b></span>
            </div>
        </Card>
    );
}

/** Inicio: el préstamo en una línea; el detalle vive en la sección Préstamo. */
export function LoanBrief({ loan, href }: { loan: LoanView; href: string }) {
    const s = summarizeLoan(loan);
    const next = s.nextInstallment;
    return (
        <Card>
            <div className="flex items-center justify-between gap-3">
                <Eyebrow>Mi préstamo</Eyebrow>
                {s.overdueInstallments > 0
                    ? <span className="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-black text-rose-700">Cuota atrasada</span>
                    : s.installmentsLeft === 0 && <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-black text-emerald-700">Pagado</span>}
            </div>
            <p className="mt-2 text-sm text-slate-600">
                Pediste <b className="text-slate-900">{fmtMoney2(loan.original)}</b> · ya devolviste <b className="text-slate-900">{fmtMoney2(loan.capitalPaid)}</b> de capital
            </p>
            <div className="my-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div className="grow-in h-full rounded-full" style={{ width: `${loan.progress}%`, background: CONCEPTS.capital.color }} />
            </div>
            <p className="text-sm text-slate-600">
                {s.installmentsLeft === 0
                    ? 'Ya pagaste todas las cuotas.'
                    : <>Te {s.installmentsLeft === 1 ? 'queda 1 cuota' : `quedan ${s.installmentsLeft} cuotas`}: capital <b className="font-mono text-slate-900">{fmtMoney2(s.capitalLeft)}</b> + interés <b className="font-mono text-slate-900">{fmtMoney2(s.interestLeft)}</b>.{next ? ` La siguiente es la de ${monthName(Number(next.period.slice(5, 7)) - 1)}.` : ''}</>}
            </p>
            <Link href={href} className="mt-3 flex min-h-11 items-center justify-between border-t border-slate-100 pt-2 text-sm font-black text-emerald-700">
                Ver mi préstamo <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
        </Card>
    );
}
