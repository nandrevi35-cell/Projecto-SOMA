"use client";

import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { CONCEPTS, fmtMoney2, periodLabel, type EnrichedCharge } from '@/lib/memberFinance';
import { adminFeeCoverNote, longDay, monthName, shortDay, yearLegend, type DueLine, type DueSummary, type MonthCell, type MonthState, type PaidGroup } from '@/lib/memberPanel';
import { Card, ChargeRow, Eyebrow, Sheet } from './ui';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function dueDetail(line: DueLine, today: string) {
    if (line.daysOverdue > 0) return line.fine > 0 ? null : `Venció el ${shortDay(line.dueDay)} · sin multa`;
    return line.partial ? `Abono parcial · falta ${fmtMoney2(line.pendingBase)}` : `Vence el ${longDay(line.dueDay, today)}`;
}

/** Pagos → Por pagar: primero lo atrasado, luego cada fecha próxima; cada multa explicada. */
export function DueList({ due, today }: { due: DueSummary; today: string }) {
    if (due.groups.length === 0) {
        return (
            <Card tone="soft" className="text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-[#1E4D2B]" aria-hidden="true" />
                <p className="mt-2 font-display text-lg font-extrabold text-[#13251A]">No tienes nada por pagar</p>
                <p className="text-sm text-[#4B5A50]">Cuando se genere tu próxima cuota aparecerá aquí.</p>
            </Card>
        );
    }
    return (
        <div className="space-y-3">
            {due.groups.map((group) => (
                <Card key={group.key} className="!pb-1.5 sm:!pb-3">
                    <section aria-label={group.overdue ? 'Atrasado' : `Vence el ${longDay(group.dueDay!, today)}`}>
                        <div className="flex items-baseline justify-between gap-2">
                            <Eyebrow className={group.overdue ? '!text-[#C2412D]' : ''}>{group.overdue ? 'Atrasado' : longDay(group.dueDay!, today)}</Eyebrow>
                            <span className="font-display text-lg font-extrabold text-[#13251A]">{fmtMoney2(group.total)}</span>
                        </div>
                        <ul className="mt-1 divide-y divide-[#EFEDE6]">
                            {group.lines.map((line) => (
                                <ChargeRow
                                    key={line.id}
                                    color={line.color}
                                    tag={CONCEPTS[line.concept].short}
                                    title={line.label}
                                    detail={dueDetail(line, today)}
                                    extra={<>
                                        {line.fine > 0 && <p className="text-[13px] font-bold text-[#C2412D]">+{fmtMoney2(line.fine)} de multa · {plural(line.daysOverdue, 'día', 'días')}</p>}
                                        {adminFeeCoverNote(line.charge) && <p className="text-[13px] font-semibold text-[#7A5B12]">{adminFeeCoverNote(line.charge)}</p>}
                                    </>}
                                    amount={fmtMoney2(line.amount)}
                                />
                            ))}
                        </ul>
                    </section>
                </Card>
            ))}
            {due.groups.length > 1 && (
                <div className="flex items-center justify-between rounded-[20px] bg-[#1E4D2B] px-4 py-3 text-[#F6F5F0]">
                    <span className="font-bold">Todo lo pendiente</span>
                    <span className="font-display text-lg font-extrabold">{fmtMoney2(due.total)}</span>
                </div>
            )}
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
    if (history.length === 0) return <Card className="text-center text-sm text-[#4B5A50]">Todavía no hay pagos registrados.</Card>;
    return (
        <div className="space-y-3">
            {history.map((group) => (
                <Card key={group.key} className="!pb-1.5 sm:!pb-3">
                    <div className="flex items-baseline justify-between gap-2">
                        <Eyebrow>{group.day ? `Pagado el ${longDay(group.day, today)}` : `Abonos de ${periodLabel(group.period)}`}</Eyebrow>
                        <span className="font-display text-lg font-extrabold text-[#1E4D2B]">{fmtMoney2(group.total)}</span>
                    </div>
                    <ul className="mt-1 divide-y divide-[#EFEDE6]">
                        {group.lines.map((line) => (
                            <ChargeRow
                                key={line.id}
                                color={line.color}
                                tag={CONCEPTS[line.concept]?.short ?? line.label}
                                title={line.label}
                                detail={paidDetail(line.partial, line.period, group.day)}
                                extra={line.fine > 0 && <p className="text-[13px] text-[#4B5A50]">Más {fmtMoney2(line.fine)} de multa</p>}
                                amount={fmtMoney2(line.amount + line.fine)}
                            />
                        ))}
                    </ul>
                </Card>
            ))}
        </div>
    );
}

// Colores del reloj del año (estados, no conceptos): verde al día, rojo atrasado.
const STATE_COLOR: Record<MonthState, string> = {
    paid: '#2E7D4F',
    partial: '#C9A24A',
    overdue: '#C2412D',
    upcoming: '#D9D5C7',
    none: '#EFEDE6',
};

function monthChargeStatus(c: EnrichedCharge): string {
    if (c.liveStatus === 'paid') return 'Pagado';
    if (c.liveStatus === 'overdue') return 'Atrasado';
    if (c.liveStatus === 'partial') return `Parcial · falta ${fmtMoney2(c.pendingBase)}`;
    return 'Por pagar';
}

/** Arco de un mes en el reloj (de las 12 en punto, en sentido horario, 2° de separación). */
function arcPath(index: number, r: number): string {
    const a0 = ((index * 30 + 1) - 90) * (Math.PI / 180);
    const a1 = ((index * 30 + 29) - 90) * (Math.PI / 180);
    const p = (a: number) => `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
    return `M${p(a0)} A${r} ${r} 0 0 1 ${p(a1)}`;
}

/** Pagos, arriba: tu año como un reloj de 12 meses; al tocar un mes se ve qué tiene. */
export function YearClock({ months, year }: { months: MonthCell[]; year: number }) {
    const [open, setOpen] = useState<MonthCell | null>(null);
    const withCharges = months.filter((m) => m.state !== 'none');
    const paid = months.filter((m) => m.state === 'paid').length;
    const legend = yearLegend(months);
    const r = 60;
    return (
        <Card className="!p-4 md:flex md:items-center md:gap-6 md:!p-5">
            <div className="flex items-center gap-3 md:flex-1">
                <svg viewBox="-80 -80 160 160" width="150" height="150" className="shrink-0" role="img" aria-label={`Tu año: ${paid} de ${withCharges.length} meses al día`}>
                    {months.map((m) => (
                        <g key={m.period}>
                            <path d={arcPath(m.index, r)} fill="none" stroke={STATE_COLOR[m.state]} strokeWidth="16" className="ring-draw" />
                            {m.state !== 'none' && (
                                <path
                                    d={arcPath(m.index, r)}
                                    fill="none"
                                    stroke="transparent"
                                    strokeWidth="34"
                                    aria-hidden="true"
                                    className="cursor-pointer"
                                    onClick={() => setOpen(m)}
                                />
                            )}
                        </g>
                    ))}
                    <text y="-2" textAnchor="middle" className="font-display" fontWeight="800" fontSize="36" fill="#13251A">{paid}</text>
                    <text y="17" textAnchor="middle" fontSize="11" fill="#4B5A50">de {withCharges.length} meses</text>
                    <text y="31" textAnchor="middle" fontSize="11" fill="#4B5A50">al día</text>
                </svg>
                <div className="min-w-0 flex-1">
                    <p className="font-display text-xl font-extrabold leading-tight text-[#13251A]">Tu año {year}</p>
                    <ul className="mt-2 space-y-1.5 text-[13px] text-[#4B5A50]">
                        {legend.filter((l) => l.state !== 'none').map((l) => (
                            <li key={l.state} className="flex items-start gap-1.5">
                                <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: STATE_COLOR[l.state] }} />
                                <span>{l.label} · <b className="text-[#13251A]">{l.months}</b></span>
                            </li>
                        ))}
                    </ul>
                    <p className="mt-2 text-xs text-[#4B5A50]">Toca un mes para ver qué tiene.</p>
                </div>
            </div>
            {/* Botones de mes para quien no apunta al arco (y para lectores de pantalla). */}
            <div className="mt-3 grid grid-cols-6 gap-1.5 md:mt-0 md:w-[300px] md:shrink-0 md:grid-cols-4">
                {months.map((m) => (
                    <button
                        key={m.period}
                        type="button"
                        disabled={m.state === 'none'}
                        onClick={() => setOpen(m)}
                        className="press flex min-h-11 flex-col items-center justify-center rounded-xl bg-[#F6F5F0] text-xs font-bold text-[#13251A] disabled:text-[#A7AFA9]"
                        aria-label={`${monthName(m.index)}: ${legend.find((l) => l.state === m.state)?.label}`}
                    >
                        {monthName(m.index).slice(0, 3).replace(/^./, (c) => c.toUpperCase())}
                        <span className="mt-1 h-1 w-5 rounded-full" style={{ background: STATE_COLOR[m.state] }} />
                    </button>
                ))}
            </div>
            {open && (
                <Sheet title={`${monthName(open.index).replace(/^./, (c) => c.toUpperCase())} ${year}`} onClose={() => setOpen(null)}>
                    <ul className="divide-y divide-[#EFEDE6]">
                        {open.charges.map((c) => (
                            <ChargeRow
                                key={c.id}
                                color={CONCEPTS[c.conceptKey].color}
                                tag={CONCEPTS[c.conceptKey].short}
                                title={CONCEPTS[c.conceptKey].label}
                                detail={monthChargeStatus(c)}
                                extra={c.fine > 0 && <p className="text-[13px] font-bold text-[#C2412D]">Multa {fmtMoney2(c.fine)}</p>}
                                amount={fmtMoney2(c.liveStatus === 'paid' ? c.paidNum : c.totalPending)}
                                amountClass={c.liveStatus === 'paid' ? 'text-[#1E4D2B]' : c.liveStatus === 'overdue' ? 'text-[#C2412D]' : 'text-[#13251A]'}
                            />
                        ))}
                    </ul>
                    {open.pending > 0 && <p className="mt-3 text-right text-sm font-bold text-[#13251A]">Falta este mes: <span className="font-display text-base font-extrabold">{fmtMoney2(open.pending)}</span></p>}
                </Sheet>
            )}
        </Card>
    );
}
