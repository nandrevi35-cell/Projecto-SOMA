'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CalendarX } from 'lucide-react';
import { CONCEPT_LABEL, MONTH_LONG, failureBadge, monthStrip, type GroupFailures, type MemberFailureView } from '@/lib/failedMonths';

const fmt = (n: number) => `$${n.toFixed(2)}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' });

/** Meses con atraso del grupo, recargados cuando cambian los cargos (`refreshKey`). */
export function useGroupFailures(groupId: string, refreshKey: unknown): GroupFailures | null {
  const [data, setData] = useState<GroupFailures | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/charges/group/${encodeURIComponent(groupId)}/failed-months`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: GroupFailures | null) => { if (alive) setData(body); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [groupId, refreshKey]);
  return data;
}

/** Franja de 12 meses: verde al día, rojo con el número de atraso, dorado el que llega al límite. */
export function MonthStrip({ year, view }: { year: number; view: MemberFailureView }) {
  return (
    <div className="grid grid-cols-12 gap-0.5" aria-hidden="true">
      {monthStrip(year, view.months).map((cell) => {
        const atLimit = cell.failed && view.limit > 0 && cell.order === view.limit;
        return (
          <span
            key={cell.period}
            title={cell.failed ? `${cell.label}: atraso n.º ${cell.order}` : cell.label}
            className={`flex h-5 items-center justify-center rounded text-[10px] font-extrabold ${atLimit ? 'bg-[#C9A24A] text-[#1E2A12]' : cell.failed ? 'bg-rose-500 text-white' : 'bg-slate-100 text-slate-400'}`}
          >
            {cell.failed ? cell.order : cell.label[0]}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Resumen del grupo arriba de la Suspensión: quién tiene meses con atraso y quién llegó al
 * límite ("Para suspender"). Tocar un socio lo abre en el panel de detalle.
 */
export function FailedMonthsOverview({ data, onSelect }: { data: GroupFailures | null; onSelect: (userId: string) => void }) {
  if (!data) return null;
  if (!data.limit) {
    return (
      <p className="mb-5 flex items-center gap-2 rounded-2xl bg-slate-50 p-3.5 text-sm text-slate-600">
        <CalendarX className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        El control de meses con atraso está apagado en este grupo (Configuración → Meses con atraso).
      </p>
    );
  }
  const withFailures = data.members.filter((m) => m.count > 0 && m.status !== 'suspended' && m.status !== 'settled');
  const toSuspend = withFailures.filter((m) => m.toSuspend).length;
  return (
    <section aria-labelledby="failed-months-overview" className="mb-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="failed-months-overview" className="text-base font-black text-slate-800">Meses con atraso</h3>
        <p className="text-sm text-slate-500">
          Límite del grupo: <b className="text-slate-700">{data.limit}</b>
          {toSuspend > 0 && <> · <b className="text-[#7A5B12]">{toSuspend} para suspender</b></>}
        </p>
      </div>
      {withFailures.length === 0 ? (
        <p className="text-sm text-slate-500">Ningún socio activo tiene meses con atraso este año.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {withFailures.map((m) => (
            <li key={m.userId}>
              <button type="button" onClick={() => onSelect(m.userId)} className="grid w-full grid-cols-1 items-center gap-2 py-2.5 text-left sm:grid-cols-[minmax(0,1fr)_minmax(0,260px)_auto] sm:gap-4">
                <span className="text-sm font-bold capitalize leading-snug text-slate-700">{(m.fullName || `${m.lastName} - ${m.firstName}`).toLowerCase()}</span>
                <MonthStrip year={data.year} view={m} />
                <span className={`justify-self-start rounded-full px-2.5 py-1 text-xs font-extrabold sm:justify-self-end ${m.toSuspend ? 'bg-[#F5ECD3] text-[#7A5B12]' : m.lastWarning ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>
                  {failureBadge(m)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Detalle de un socio en el panel de Suspensión: cada mes con atraso y por qué. */
export function FailedMonthsDetail({ data, userId }: { data: GroupFailures | null; userId: string }) {
  const view = data?.members.find((m) => m.userId === userId);
  if (!data || !data.limit || !view || view.count === 0) return null;
  return (
    <section aria-labelledby="failed-months-detail" className={`rounded-3xl border p-5 shadow-sm ${view.toSuspend ? 'border-[#E8D49A] bg-[#FBF6E7]' : 'border-slate-200 bg-white'}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id="failed-months-detail" className="flex items-center gap-2 text-sm font-black uppercase tracking-widest text-slate-600">
          {view.toSuspend ? <AlertTriangle className="h-4 w-4 text-[#A07A1F]" aria-hidden="true" /> : <CalendarX className="h-4 w-4 text-rose-500" aria-hidden="true" />}
          Meses con atraso · {view.count} de {data.limit}
        </h3>
        {view.toSuspend && <span className="rounded-full bg-[#C9A24A] px-2.5 py-1 text-xs font-extrabold text-[#1E2A12]">Para suspender</span>}
      </div>
      <MonthStrip year={data.year} view={view} />
      <ul className="mt-4 space-y-3">
        {view.months.map((month) => (
          <li key={month.period}>
            <p className="text-sm font-bold capitalize text-slate-700">{MONTH_LONG[Number(month.period.slice(5)) - 1]}</p>
            <ul className="mt-1 space-y-0.5">
              {month.items.map((item, i) => (
                <li key={i} className="text-[13px] text-slate-600">
                  {CONCEPT_LABEL[item.type] || 'Cuota'} {fmt(item.amount)} · vencía el {day(item.dueDate)} ·{' '}
                  {item.paidAt ? <>pagó el {day(item.paidAt)} ({item.daysLate} {item.daysLate === 1 ? 'día' : 'días'} tarde)</> : <b className="text-rose-700">sigue pendiente ({item.daysLate} {item.daysLate === 1 ? 'día' : 'días'})</b>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {view.toSuspend && (
        <p className="mt-4 text-[13px] leading-relaxed text-[#5B430C]">
          Llegó al límite del grupo. Si corresponde, haz el cierre (cuotas pendientes, intereses, ahorro) y luego suspéndelo con el botón de arriba. SOMA no lo suspende solo.
        </p>
      )}
    </section>
  );
}
