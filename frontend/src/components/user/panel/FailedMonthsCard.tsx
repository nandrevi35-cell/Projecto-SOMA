"use client";

import { CalendarX } from 'lucide-react';
import { Card, Eyebrow } from './ui';
import { CONCEPT_LABEL, MONTH_LONG, monthStrip } from '@/lib/failedMonths';
import type { MyFailures } from '@/app/(user)/groups/[slug]/useMemberFailures';

const day = (iso: string) => new Date(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', timeZone: 'America/Guayaquil' });

/**
 * "Meses con atraso" en Inicio (docs/meses-fallados.md): solo aparece si el grupo tiene el
 * control y el socio lleva al menos un mes. Muestra el año en 12 casillas, cuántos le quedan
 * y por qué cada mes contó, en sus palabras.
 */
export default function FailedMonthsCard({ data }: { data: MyFailures }) {
    if (!data.limit || data.count === 0 || data.status === 'suspended' || data.status === 'settled') return null;
    const remaining = data.limit - data.count;
    const tone = remaining <= 0 ? 'danger' : remaining === 1 ? 'warn' : 'plain';
    const headline = remaining <= 0
        ? `Llegaste a ${data.count} meses con atraso`
        : `${data.count} de ${data.limit} meses con atraso`;
    const note = remaining <= 0
        ? 'Es el límite del grupo: la administración revisará la suspensión de tu cuenta y se comunicará contigo.'
        : remaining === 1
            ? 'Te queda uno: si otro mes se paga después del vencimiento, la administración revisará la suspensión de tu cuenta.'
            : `Al llegar a ${data.limit}, la administración revisa la suspensión de la cuenta. Paga hasta el día de vencimiento para no sumar más.`;
    return (
        <Card tone={tone}>
            <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FBE4DE] text-[#C2412D]"><CalendarX className="h-5 w-5" aria-hidden="true" /></span>
                <div className="min-w-0">
                    <Eyebrow>Meses con atraso este año</Eyebrow>
                    <p className="mt-0.5 font-display text-lg font-extrabold text-[#13251A]">{headline}</p>
                </div>
            </div>
            <div className="mt-4 grid grid-cols-12 gap-1" aria-hidden="true">
                {monthStrip(data.year, data.months).map((cell) => (
                    <span key={cell.period} className="flex flex-col items-center gap-1">
                        <span className={`h-3 w-full rounded-full ${cell.failed ? 'bg-[#C2412D]' : 'bg-[#E4E1D6]'}`} />
                        <span className={`text-[11px] font-bold ${cell.failed ? 'text-[#C2412D]' : 'text-[#6B776F]'}`}>{cell.label[0]}</span>
                    </span>
                ))}
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#4B5A50]">{note}</p>
            <details className="mt-3">
                <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold text-[#1E4D2B]">Ver por qué contó cada mes</summary>
                <ul className="mt-1 space-y-2">
                    {data.months.map((month) => (
                        <li key={month.period} className="text-sm text-[#4B5A50]">
                            <b className="capitalize text-[#13251A]">{MONTH_LONG[Number(month.period.slice(5)) - 1]}</b>
                            {month.items.map((item, i) => (
                                <span key={i} className="block">
                                    {CONCEPT_LABEL[item.type] || 'Cuota'}: vencía el {day(item.dueDate)}, {item.paidAt ? `la pagaste el ${day(item.paidAt)}` : 'todavía está pendiente'}.
                                </span>
                            ))}
                        </li>
                    ))}
                </ul>
            </details>
        </Card>
    );
}
