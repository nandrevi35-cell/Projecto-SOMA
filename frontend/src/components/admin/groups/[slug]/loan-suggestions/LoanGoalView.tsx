'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DotTexture } from '@/components/capital/visuals';
import { apiErrorMessage } from '@/lib/apiPayloads';
import {
    MONTHS_SHORT, about, cashChart, ecShortDateTime, groupScale, memberGoalStatus, nearestMonth, optionTitle, sortMembers,
    type AdminMemberGoal, type GroupGoalView,
} from '@/lib/loanSuggestions';

const FOREST = '#1E4D2B';
const FOREST_SOFT = '#8DB39A';
const GOLD = '#C9A24A';
const INK = '#13251A';
const MUTED = '#4B5A50';

const money = (n: number) => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const whole = (n: number) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

const TONE: Record<'ok' | 'gap' | 'off' | 'wait', string> = {
    ok: 'text-[#1E4D2B]',
    gap: 'text-[#9C3524]',
    off: 'text-[#6B776F]',
    wait: 'text-[#7A5B12]',
};

/**
 * Caja → Préstamos → «Camino al 65 %» (docs/sugerencias-de-prestamo.md §5.2): cada socio frente
 * a la meta del umbral del cierre, lo que se le sugiere este mes y cuánto podrá prestar el grupo.
 * Trae sus propios datos; solo lee.
 */
export default function LoanGoalView({ groupId }: { groupId?: string }) {
    const [data, setData] = useState<GroupGoalView | null>(null);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        if (!groupId) return;
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/loan-suggestions`, { cache: 'no-store' });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo calcular el camino al 65 %'));
            setData(body as GroupGoalView);
            setError('');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudo calcular el camino al 65 %');
        }
    }, [groupId]);
    useEffect(() => { void load(); }, [load]);

    if (error) return <p className="rounded-2xl bg-[#FBF1EE] p-4 text-sm font-semibold text-[#9C3524]">{error}</p>;
    if (!data) return <div className="space-y-3" role="status"><span className="sr-only">Calculando…</span><div className="skeleton h-32 rounded-[26px]" /><div className="skeleton h-72 rounded-[26px]" /></div>;
    return <LoanGoalContent data={data} />;
}

/** La vista con los datos ya cargados (separada para poder mostrarla sin pedirlos). */
export function LoanGoalContent({ data }: { data: GroupGoalView }) {
    if (!data.available) return <p className="rounded-2xl bg-[#F6F5F0] p-4 text-sm font-medium text-[#4B5A50]">{data.reason}</p>;

    const t = data.totals;
    const threshold = data.thresholdPercent ?? 65;
    const paceText = !data.pace || data.pace.source === 'none' || data.pace.amount <= 0
        ? 'Todavía no hay ritmo de préstamos: la proyección cuenta solo los préstamos vigentes.'
        : `El grupo presta unos ${whole(data.pace.amount)} al mes a ${data.pace.termMonths} ${data.pace.termMonths === 1 ? 'mes' : 'meses'}${data.pace.source === 'previous_cycle' ? ' (ritmo del año anterior)' : ''}; la proyección lo supone igual hasta noviembre.`;

    return (
        <div className="flex flex-col gap-4 text-[#13251A]">
            <section className="relative overflow-hidden rounded-[26px] bg-[#1E4D2B] p-5 text-[#F6F5F0] sm:p-6">
                <DotTexture />
                <div className="relative">
                    <p className="text-[11.5px] font-bold uppercase tracking-[0.1em] text-[#CFE0D4]">Camino al {threshold} %</p>
                    <p className="mt-1 max-w-2xl text-sm text-[#DCE8DF]">
                        Para recibir todo su interés en diciembre, cada socio paga en sus propios préstamos al menos el {threshold} % del interés que ganan sus ahorros de cuota y agasajo.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-3 [&>*]:min-w-[130px] [&>*]:flex-1">
                        <Kpi value={`${t.short} de ${t.members}`} label={`no llegarían al ${threshold} % si todo sigue igual`} />
                        <Kpi value={String(t.short - t.excluded)} label={`pueden recibir una propuesta${t.excluded ? ` (${t.excluded} no: atraso, préstamo vigente u otro motivo)` : ''}`} />
                        <Kpi value={whole(t.lendableNow)} label="puede prestar hoy el grupo" />
                        <Kpi value={whole(t.atRisk)} label="interés que esos socios dejarían de recibir" />
                    </div>
                </div>
            </section>

            <RoundStrip data={data} />

            <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch">
                <section className="flex-[1.35] rounded-[26px] bg-white p-4 shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)] sm:p-5">
                    <h3 className="font-display text-lg font-extrabold">Interés propio de cada socio frente a su {threshold} %</h3>
                    <Legend items={[{ color: FOREST, label: 'Pagado' }, { color: FOREST_SOFT, label: 'Por pagar (préstamos vigentes)' }, { color: GOLD, label: `${threshold} % proyectado a diciembre`, line: true }]} />
                    <MemberBars members={data.members} nextUserId={data.round?.next?.userId ?? null} />
                </section>
                <section className="flex-1 rounded-[26px] bg-white p-4 shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)] sm:p-5">
                    <h3 className="font-display text-lg font-extrabold">Cuánto podrá prestar el grupo</h3>
                    <Legend items={[{ color: FOREST, label: 'Al ritmo de hoy' }, { color: GOLD, label: 'Si se toman las sugerencias' }]} />
                    <CashChart data={data} />
                    <p className="mt-2 text-xs leading-relaxed text-[#4B5A50]">
                        Hasta hoy es lo real; después, la proyección: lo que falta cobrar (al {Math.round(data.collectionRate * 100)} % que se cobra en el ciclo), el ahorro extra y los préstamos al ritmo del grupo. {paceText} Diciembre es antes de las entregas del cierre.
                    </p>
                </section>
            </div>
        </div>
    );
}

/** La ronda del mes: a quién se le está preguntando, quién sigue y cómo respondieron. */
function RoundStrip({ data }: { data: GroupGoalView }) {
    const r = data.round;
    if (!r) return null;
    const enabled = data.config.enabled;
    const mode = !enabled ? 'Apagadas' : r.mode === 'test' ? 'En prueba (te llegan a ti)' : 'A cada socio';
    const now = r.open
        ? `Le estamos preguntando a ${r.open.fullName}: responde hasta el ${ecShortDateTime(r.open.expiresAt)}.`
        : r.next
            ? `${enabled ? 'La próxima pregunta es para' : 'Si se encienden, la primera sería para'} ${r.next.fullName}.`
            : r.period ? 'Nadie más en la fila este mes: el próximo mes, propuestas nuevas.' : 'La ronda empieza el día siguiente al día de pago.';
    return (
        <section className="rounded-[26px] bg-white p-4 shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-lg font-extrabold">Propuestas por WhatsApp, de una en una</h3>
                <span className="rounded-full bg-[#F5ECD3] px-3 py-1 text-xs font-bold text-[#7A5B12]">{mode}</span>
            </div>
            <p className="mt-1 text-sm font-semibold text-[#13251A]">{now}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#4B5A50]">
                SOMA le pregunta a una persona a la vez (sin préstamo vigente y al día, primero a quien más perdería) y espera hasta 24 horas: si dice que no o no responde, pasa a la siguiente. Si responde 1 o 2, se registra la solicitud y tú la apruebas.
                {r.counts.asked > 0 && ` Este mes: ${r.counts.asked} ${r.counts.asked === 1 ? 'pregunta' : 'preguntas'}, ${r.counts.accepted} ${r.counts.accepted === 1 ? 'aceptada' : 'aceptadas'}, ${r.counts.declined} con no y ${r.counts.expired} sin respuesta.`}
            </p>
        </section>
    );
}

function Kpi({ value, label }: { value: string; label: string }) {
    return (
        <div className="rounded-2xl bg-white/10 px-4 py-3">
            <p className="font-display text-2xl font-extrabold leading-none">{value}</p>
            <p className="mt-1 text-[13px] leading-snug text-[#DCE8DF]">{label}</p>
        </div>
    );
}

function Legend({ items }: { items: Array<{ color: string; label: string; line?: boolean }> }) {
    return (
        <div className="mb-2 mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-[#4B5A50]">
            {items.map((i) => (
                <span key={i.label} className="flex items-center gap-1.5">
                    <i className={`inline-block rounded-sm ${i.line ? 'h-3.5 w-[3px]' : 'h-2.5 w-3.5'}`} style={{ background: i.color }} />{i.label}
                </span>
            ))}
        </div>
    );
}

function MemberBars({ members, nextUserId }: { members: AdminMemberGoal[]; nextUserId: string | null }) {
    const sorted = useMemo(() => sortMembers(members), [members]);
    const scale = useMemo(() => groupScale(members), [members]);
    const [open, setOpen] = useState<string | null>(null);
    if (!sorted.length) return <p className="py-6 text-sm text-[#4B5A50]">Todavía ningún socio tiene interés ganado.</p>;
    const pct = (v: number) => `${Math.min(100, (Math.max(0, v) / scale) * 100)}%`;
    return (
        <ul className="divide-y divide-[#EFEDE6]">
            {sorted.map((m) => {
                const status = memberGoalStatus(m, nextUserId);
                const own = m.ownPaid + m.ownPending;
                const expanded = open === m.userId;
                return (
                    <li key={m.userId} className="py-2.5">
                        <button type="button" onClick={() => setOpen(expanded ? null : m.userId)} aria-expanded={expanded}
                            className="grid w-full grid-cols-1 items-center gap-1.5 text-left sm:grid-cols-[minmax(0,13rem)_1fr_8.5rem] sm:gap-3">
                            <span className="min-w-0 text-sm leading-tight">
                                <span className="font-semibold">{m.fullName}</span>
                                <span className="block text-xs text-[#6B776F]">Sus ahorros ganarían {money(m.attributed)}</span>
                            </span>
                            <span className="relative block h-3.5 rounded-full bg-[#F0EEE7]" role="img"
                                aria-label={`Pagado ${money(m.ownPaid)}, por pagar ${money(m.ownPending)}, meta ${money(m.goal)}`}>
                                <span className="absolute inset-y-0 left-0 flex overflow-hidden rounded-full" style={{ width: pct(own) }}>
                                    {m.ownPaid > 0 && <span className="h-full" style={{ width: `${(m.ownPaid / Math.max(0.01, own)) * 100}%`, background: FOREST }} />}
                                    {m.ownPending > 0 && <span className="h-full border-l-2 border-white" style={{ flex: 1, background: FOREST_SOFT }} />}
                                </span>
                                <span className="absolute -top-1 -bottom-1 w-[3px] rounded-full" style={{ left: `calc(${pct(m.goal)} - 1.5px)`, background: GOLD }} />
                            </span>
                            <span className={`text-xs font-bold sm:text-right ${TONE[status.tone]}`}>
                                {status.label}{!m.reaches && <span className="block font-semibold text-[#6B776F]">Faltan {money(m.gap)}</span>}
                            </span>
                        </button>
                        {expanded && (
                            <div className="animate-in fade-in mt-2 rounded-2xl bg-[#F6F5F0] p-3 text-[13px] leading-relaxed text-[#4B5A50]">
                                <p>Pagó {money(m.ownPaid)} de interés y tiene {money(m.ownPending)} por pagar; su meta es {money(m.goal)}.</p>
                                {!m.reaches && m.payoutIfReach != null && m.payoutIfNot != null && m.payoutIfReach > m.payoutIfNot && (
                                    <p>Si llega, recibiría unos {about(m.payoutIfReach)} en diciembre; si no, unos {about(m.payoutIfNot)}.</p>
                                )}
                                {m.offer ? (
                                    <p className="font-semibold text-[#13251A]">
                                        Propuesta del {ecShortDateTime(m.offer.askedAt)}: {m.offer.options.map(optionTitle).join(' o ')} · {status.label.toLowerCase()}
                                        {m.offer.status === 'asked' ? ` (responde hasta el ${ecShortDateTime(m.offer.expiresAt)})` : ''}.
                                    </p>
                                ) : m.options.length > 0 && <p className="font-semibold text-[#13251A]">Se le propondría: {m.options.map(optionTitle).join(' o ')}{m.noCash ? ' (hoy no alcanza la caja)' : ''}.</p>}
                                {!m.reaches && m.excluded && <p>Sin sugerencia: {status.label.toLowerCase()}.</p>}
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

const BOX = { left: 46, right: 428, top: 14, bottom: 250 };

function CashChart({ data }: { data: GroupGoalView }) {
    const chart = useMemo(() => cashChart(data.cash, BOX), [data.cash]);
    const [hover, setHover] = useState<number | null>(null);
    const [table, setTable] = useState(false);
    if (!data.cash.length) return <p className="py-6 text-sm text-[#4B5A50]">El ciclo ya terminó.</p>;
    const point = hover == null ? null : data.cash.find((p) => p.monthIndex === hover);
    const todayX = chart.x(Math.max(0, data.monthIndex));
    return (
        <>
            <div className="relative">
                <svg viewBox="0 0 440 280" className="w-full" role="img" aria-label="Dinero que el grupo puede prestar, de enero a diciembre"
                    onMouseLeave={() => setHover(null)}
                    onMouseMove={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setHover(nearestMonth(((e.clientX - r.left) / r.width) * 440, BOX));
                    }}>
                    {chart.ticks.map((v) => (
                        <g key={v}>
                            <line x1={BOX.left} x2={BOX.right} y1={chart.y(v)} y2={chart.y(v)} stroke="#ECEAE2" />
                            <text x={BOX.left - 6} y={chart.y(v) + 4} fontSize="11" fill={MUTED} textAnchor="end">{whole(v)}</text>
                        </g>
                    ))}
                    {MONTHS_SHORT.map((m, i) => <text key={m} x={chart.x(i)} y={BOX.bottom + 18} fontSize="11" fill={MUTED} textAnchor="middle">{m}</text>)}
                    {data.monthIndex >= 0 && data.monthIndex < 11 && (
                        <>
                            <rect x={todayX} y={BOX.top} width={BOX.right - todayX} height={BOX.bottom - BOX.top} fill="#F6F5F0" />
                            <text x={todayX + 6} y={BOX.top + 12} fontSize="11" fill={MUTED}>proyección →</text>
                        </>
                    )}
                    {chart.actualPath && <path d={chart.actualPath} fill="none" stroke={FOREST} strokeWidth="2" strokeLinejoin="round" />}
                    {chart.projectedPath && <path d={chart.projectedPath} fill="none" stroke={FOREST} strokeWidth="2" strokeDasharray="5 4" />}
                    {chart.suggestionsPath && <path d={chart.suggestionsPath} fill="none" stroke={GOLD} strokeWidth="2" strokeDasharray="5 4" />}
                    {hover != null && <line x1={chart.x(hover)} x2={chart.x(hover)} y1={BOX.top} y2={BOX.bottom} stroke={MUTED} strokeWidth="1" />}
                    {chart.last.base != null && (
                        <text x={BOX.right} y={chart.y(chart.last.base) - 8} fontSize="11.5" fill={INK} textAnchor="end">{whole(chart.last.base)}</text>
                    )}
                    {chart.last.withSuggestions != null && Math.abs(chart.y(chart.last.withSuggestions) - chart.y(chart.last.base ?? 0)) > 14 && (
                        <text x={BOX.right} y={chart.y(chart.last.withSuggestions) + 16} fontSize="11.5" fill={INK} textAnchor="end">{whole(chart.last.withSuggestions)}</text>
                    )}
                </svg>
                {point && (
                    <div className="pointer-events-none absolute left-2 top-2 rounded-xl bg-[#13251A] px-3 py-2 text-xs leading-relaxed text-white shadow-lg">
                        <b>{MONTHS_SHORT[point.monthIndex]} {data.cycleYear}</b> {point.kind === 'projected' ? '(proyección)' : point.kind === 'today' ? '(hoy)' : '(real)'}
                        {point.base != null && <div>{point.kind === 'projected' ? 'Al ritmo de hoy' : 'Caja'}: {money(point.base)}</div>}
                        {point.kind === 'projected' && point.withSuggestions != null && <div>Con sugerencias: {money(point.withSuggestions)}</div>}
                    </div>
                )}
            </div>
            <button type="button" onClick={() => setTable((v) => !v)} className="mt-1 min-h-11 text-xs font-bold text-[#1E4D2B] underline-offset-2 hover:underline">
                {table ? 'Ocultar tabla' : 'Ver como tabla'}
            </button>
            {table && (
                <table className="w-full text-[13px]">
                    <thead><tr className="text-left text-xs text-[#6B776F]"><th className="py-1">Mes</th><th className="py-1 text-right">Al ritmo de hoy</th><th className="py-1 text-right">Con sugerencias</th></tr></thead>
                    <tbody>
                        {data.cash.map((p) => (
                            <tr key={p.monthIndex} className="border-t border-[#EFEDE6]">
                                <td className="py-1">{MONTHS_SHORT[p.monthIndex]}{p.kind === 'today' ? ' (hoy)' : p.kind === 'actual' ? ' (real)' : ''}</td>
                                <td className="py-1 text-right tabular-nums">{p.base == null ? '—' : money(p.base)}</td>
                                <td className="py-1 text-right tabular-nums">{p.kind === 'projected' && p.withSuggestions != null ? money(p.withSuggestions) : '—'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </>
    );
}
