"use client";

import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { CONCEPTS, fmtMoney2, periodLabel, type EnrichedCharge } from '@/lib/memberFinance';
import { longDay, monthName, shortDay, type DueLine, type DueSummary, type MonthCell, type PaidGroup } from '@/lib/memberPanel';
import { ChargeRow, Sheet } from './ui';

function dueDetail(line: DueLine, today: string) {
    if (line.daysOverdue > 0) return `Venció el ${shortDay(line.dueDay)} · ${line.daysOverdue} ${line.daysOverdue === 1 ? 'día' : 'días'} de atraso`;
    return line.partial ? `Abono parcial · falta ${fmtMoney2(line.pendingBase)}` : `Vence el ${longDay(line.dueDay, today)}`;
}

/** Pagos → Por pagar: primero lo atrasado, luego cada fecha próxima; cada multa explicada. */
export function DueList({ due, today }: { due: DueSummary; today: string }) {
    if (due.groups.length === 0) {
        return (
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
                <p className="mt-2 font-black text-emerald-900">No tienes nada por pagar</p>
                <p className="text-sm text-emerald-800">Cuando se genere tu próxima cuota aparecerá aquí.</p>
            </div>
        );
    }
    return (
        <div className="space-y-4">
            {due.groups.map((group) => (
                <section key={group.key} aria-label={group.overdue ? 'Atrasado' : `Vence el ${longDay(group.dueDay!, today)}`}>
                    <div className={`mb-2 flex items-baseline justify-between px-1 text-sm font-black uppercase tracking-wide ${group.overdue ? 'text-rose-600' : 'text-slate-500'}`}>
                        <span>{group.overdue ? 'Atrasado' : longDay(group.dueDay!, today)}</span>
                        <span className="font-mono">{fmtMoney2(group.total)}</span>
                    </div>
                    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                        {group.lines.map((line) => (
                            <ChargeRow
                                key={line.id}
                                color={line.color}
                                title={line.label}
                                detail={dueDetail(line, today)}
                                extra={line.fine > 0 && <p className="text-sm font-semibold text-rose-600">Incluye {fmtMoney2(line.fine)} de multa por el atraso</p>}
                                amount={fmtMoney2(line.amount)}
                            />
                        ))}
                    </ul>
                </section>
            ))}
            <div className="flex items-center justify-between rounded-2xl bg-slate-100 px-4 py-3 font-black text-slate-900">
                <span>Todo lo pendiente</span>
                <span className="font-mono">{fmtMoney2(due.total)}</span>
            </div>
        </div>
    );
}

/** El mes del cargo solo se nombra si no es el mismo mes en que se pagó. */
function paidDetail(partial: boolean, period: string, day: string | null): string | undefined {
    const parts: string[] = [];
    if (partial) parts.push('Abono parcial');
    if (!day || day.slice(0, 7) !== period) parts.push(`Cargo de ${monthName(Number(period.slice(5, 7)) - 1)}${period.slice(0, 4) !== (day ?? period).slice(0, 4) ? ` de ${period.slice(0, 4)}` : ''}`);
    return parts.length ? parts.join(' · ') : undefined;
}

/** Pagos → Pagados: lo que ya pagué, agrupado por el día en que quedó pagado. */
export function PaidList({ history, today }: { history: PaidGroup[]; today: string }) {
    if (history.length === 0) return <p className="rounded-3xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Todavía no hay pagos registrados.</p>;
    return (
        <div className="space-y-4">
            {history.map((group) => (
                <section key={group.key}>
                    <div className="mb-2 flex items-baseline justify-between px-1 text-sm font-black uppercase tracking-wide text-slate-500">
                        <span>{group.day ? `Pagado el ${longDay(group.day, today)}` : `Abonos de ${periodLabel(group.period)}`}</span>
                        <span className="font-mono">{fmtMoney2(group.total)}</span>
                    </div>
                    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                        {group.lines.map((line) => (
                            <ChargeRow
                                key={line.id}
                                color={line.color}
                                title={line.label}
                                detail={paidDetail(line.partial, line.period, group.day)}
                                extra={line.fine > 0 && <p className="text-sm text-slate-500">Más {fmtMoney2(line.fine)} de multa</p>}
                                amount={fmtMoney2(line.amount + line.fine)}
                            />
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}

const MONTH_STYLE: Record<MonthCell['state'], { box: string; label: string }> = {
    paid: { box: 'border-emerald-200 bg-emerald-50 text-emerald-800', label: 'Al día' },
    partial: { box: 'border-amber-200 bg-amber-50 text-amber-800', label: 'Parcial' },
    overdue: { box: 'border-rose-200 bg-rose-50 text-rose-700', label: 'Atrasado' },
    upcoming: { box: 'border-slate-200 bg-white text-slate-700', label: 'Por pagar' },
    none: { box: 'border-dashed border-slate-200 bg-transparent text-slate-400', label: 'Sin cargos' },
};
const SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function monthChargeStatus(c: EnrichedCharge): string {
    if (c.liveStatus === 'paid') return 'Pagado';
    if (c.liveStatus === 'overdue') return 'Atrasado';
    if (c.liveStatus === 'partial') return `Parcial · falta ${fmtMoney2(c.pendingBase)}`;
    return 'Por pagar';
}

/** Pagos → Mi año: 12 casillas, una por mes; al tocar una se ve qué tiene ese mes. */
export function YearMonths({ months, year }: { months: MonthCell[]; year: number }) {
    const [open, setOpen] = useState<MonthCell | null>(null);
    return (
        <section aria-labelledby="year-title">
            <h2 id="year-title" className="mb-2 px-1 text-sm font-black uppercase tracking-wide text-slate-500">Mi año {year}</h2>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-12">
                {months.map((m) => {
                    const style = MONTH_STYLE[m.state];
                    return (
                        <button
                            key={m.period}
                            type="button"
                            disabled={m.state === 'none'}
                            onClick={() => setOpen(m)}
                            className={`min-h-16 rounded-2xl border px-1 py-2 text-center ${style.box}`}
                            aria-label={`${monthName(m.index)}: ${style.label}`}
                        >
                            <span className="block text-sm font-black">{SHORT[m.index]}</span>
                            <span className="block text-xs font-semibold">{style.label}</span>
                        </button>
                    );
                })}
            </div>
            <p className="mt-2 px-1 text-sm text-slate-500">Toca un mes para ver qué pagaste y qué falta.</p>
            {open && (
                <Sheet title={`${monthName(open.index).replace(/^./, (c) => c.toUpperCase())} ${year}`} onClose={() => setOpen(null)}>
                    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
                        {open.charges.map((c) => (
                            <ChargeRow
                                key={c.id}
                                color={CONCEPTS[c.conceptKey].color}
                                title={CONCEPTS[c.conceptKey].label}
                                detail={monthChargeStatus(c)}
                                extra={c.fine > 0 && <p className="text-sm font-semibold text-rose-600">Multa {fmtMoney2(c.fine)}</p>}
                                amount={fmtMoney2(c.liveStatus === 'paid' ? c.paidNum : c.totalPending)}
                                amountClass={c.liveStatus === 'paid' ? 'text-emerald-700' : c.liveStatus === 'overdue' ? 'text-rose-700' : 'text-slate-900'}
                            />
                        ))}
                    </ul>
                    {open.pending > 0 && <p className="mt-3 text-right text-sm font-black text-slate-900">Falta este mes: <span className="font-mono">{fmtMoney2(open.pending)}</span></p>}
                </Sheet>
            )}
        </section>
    );
}
