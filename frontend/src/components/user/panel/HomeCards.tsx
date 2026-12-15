"use client";

import { useId } from 'react';
import { roundMoney } from '@/utils/money';
import Link from 'next/link';
import { CheckCircle2, ChevronRight, TrendingUp } from 'lucide-react';
import { JAR_PATH } from '@/components/capital/visuals';
import { fmtMoney2, type LoanView } from '@/lib/memberFinance';
import { conceptsInWords, daysUntil, dueComposition, longDay, monthName, summarizeLoan, type DueSummary, type MonthCell, type SavingsGoal } from '@/lib/memberPanel';
import { BigMoney, Card, Eyebrow, Hero } from './ui';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

// Tonos claros de cuota y agasajo sobre el verde bosque (los oscuros no se leen ahí).
const ON_FOREST = { fee: '#5DBB85', agasajo: '#C7A6E3', paid: '#C9A24A', overdue: '#E27A62', empty: 'rgba(246,245,240,0.22)' };

/** La vasija de la marca llenándose con lo ahorrado: cuota abajo, agasajo encima. */
function SavingsJar({ fee, agasajo, target, pct }: { fee: number; agasajo: number; target: number; pct: number }) {
    const id = useId().replace(/:/g, '');
    const bottom = 192;
    const capacity = 142; // de y=50 (cuello) a y=192 (base)
    const scale = target > 0 ? capacity / target : 0;
    const feeH = Math.min(capacity, fee * scale);
    const agH = Math.min(capacity - feeH, agasajo * scale);
    const top = bottom - feeH - agH;
    return (
        <svg role="img" aria-label={`Vasija llena al ${pct} por ciento`} width="112" height="140" viewBox="0 0 160 200" className="shrink-0">
            <defs><clipPath id={`sj-${id}`}><path d={JAR_PATH} /></clipPath></defs>
            <g clipPath={`url(#sj-${id})`}>
                <rect x="0" y="36" width="160" height="160" fill="#16402A" />
                <g className="jar-fill" style={{ transformOrigin: '80px 192px' }}>
                    {feeH > 0 && <rect x="0" y={bottom - feeH} width="160" height={feeH + 1} fill={ON_FOREST.fee} />}
                    {agH > 0 && <rect x="0" y={bottom - feeH - agH} width="160" height={agH + 0.5} fill={ON_FOREST.agasajo} />}
                    {feeH + agH > 2 && <path d={`M0 ${top} Q40 ${top - 6} 80 ${top} T160 ${top} V${top + 5} H0Z`} fill="#F6F5F0" opacity="0.25" />}
                </g>
            </g>
            <path d={JAR_PATH} fill="none" stroke="#F6F5F0" strokeWidth="3" />
            <rect x="46" y="28" width="68" height="10" rx="5" fill="#F6F5F0" />
            <text x="80" y="140" textAnchor="middle" className="font-display" fontWeight="800" fontSize="30" fill={pct >= 45 ? '#10301B' : '#F6F5F0'}>{pct}%</text>
        </svg>
    );
}

/** Inicio, arriba: «¿cuánto llevo ahorrado?» con la vasija y los 12 meses del ciclo. */
export function SavingsHero({ firstName, goal, cuotas, agasajo, months, groupName, accountLabel }: {
    firstName: string; accountLabel?: string; goal: SavingsGoal; cuotas: number; agasajo: number; months: MonthCell[]; groupName?: string;
}) {
    const overdueMonths = months.filter((m) => m.state === 'overdue');
    const pipColor = (m: MonthCell) => m.state === 'paid' ? ON_FOREST.paid
        : m.state === 'overdue' ? ON_FOREST.overdue
            : m.state === 'partial' ? 'rgba(201,162,74,0.55)' : ON_FOREST.empty;
    // Gestión cubierta con su ahorro (docs/pago-de-gestion.md): ese dinero ya se entregó a la
    // administración y vuelve cuando paga la gestión.
    const covered = goal.adminFeeCovered;
    const feeShown = Math.max(0, roundMoney(cuotas - (covered?.fee ?? 0)));
    const agasajoShown = Math.max(0, roundMoney(agasajo - (covered?.agasajo ?? 0)));
    const middle = overdueMonths.length === 1 ? `${MONTH_SHORT[overdueMonths[0].index]} atrasado`
        : overdueMonths.length > 1 ? `${overdueMonths.length} meses atrasados` : 'Tu año';
    return (
        <Hero>
            <div className="flex items-end gap-3">
                <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] font-bold uppercase tracking-[0.1em] text-[#C9A24A]">{accountLabel ? `Tu ${accountLabel.toLowerCase()}` : firstName ? `Hola, ${firstName}` : 'Mi ahorro'}</p>
                    {groupName && <p className="mt-0.5 truncate text-sm text-[#CFE0D2]">{groupName}</p>}
                    <p className="mt-2"><BigMoney value={goal.saved} className="text-[44px] sm:text-5xl" /></p>
                    <p className="mt-2 text-[13px] text-[#CFE0D2]">
                        {goal.target > 0 ? <>de <b className="text-[#F6F5F0]">{fmtMoney2(goal.target)}</b> que ahorras en el ciclo</> : 'ahorrado en el ciclo'}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#E7EFE6]">
                        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: ON_FOREST.fee }} />Cuotas {fmtMoney2(feeShown)}</span>
                        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: ON_FOREST.agasajo }} />Agasajo {fmtMoney2(agasajoShown)}</span>
                    </div>
                    {covered && (
                        <p className="mt-2 text-xs leading-snug text-[#F1DFAE]">
                            −{fmtMoney2(covered.total)} cubren tu cuota de gestión pendiente. Cuando la pagues, vuelven a tu ahorro.
                        </p>
                    )}
                </div>
                <SavingsJar fee={feeShown} agasajo={agasajoShown} target={goal.target} pct={goal.pct} />
            </div>
            <div className="mt-4 flex gap-[5px]" role="img" aria-label={`Tus 12 meses: ${months.filter((m) => m.state === 'paid').length} pagados${overdueMonths.length ? `, ${overdueMonths.length} con atraso` : ''}`}>
                {months.map((m) => <span key={m.period} title={`${monthName(m.index)}`} className="h-1.5 flex-1 rounded-full" style={{ background: pipColor(m) }} />)}
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] text-[#9DB8A4]">
                <span>Ene</span><span className={overdueMonths.length ? 'font-bold text-[#F3B7A8]' : ''}>{middle}</span><span>Dic</span>
            </div>
        </Hero>
    );
}

/** Barra de composición: un tramo por concepto, la multa rayada al final. */
function CompositionBar({ parts }: { parts: ReturnType<typeof dueComposition> }) {
    const total = parts.reduce((s, p) => s + p.amount, 0);
    if (total <= 0) return null;
    return (
        <div className="mt-2.5 flex h-[18px] gap-[2px] overflow-hidden rounded-[5px]" role="img" aria-label={parts.map((p) => `${p.label} ${fmtMoney2(p.amount)}`).join(', ')}>
            {parts.map((p) => (
                <span
                    key={p.key}
                    className="h-full min-w-[3px]"
                    style={{
                        flexGrow: p.amount,
                        flexBasis: 0,
                        background: p.key === 'fine'
                            ? `repeating-linear-gradient(45deg, ${p.color} 0 4px, #D96A55 4px 6px)`
                            : p.color,
                    }}
                />
            ))}
        </div>
    );
}

/** Inicio: «¿cuánto debo?». Atrasado con su composición y cuánto sube la multa por día. */
export function DueCard({ due, today, fineGrowth, pagosHref, onHowToPay }: {
    due: DueSummary; today: string; fineGrowth: number; pagosHref: string; onHowToPay: () => void;
}) {
    const overdueGroup = due.groups.find((g) => g.overdue);
    if (!overdueGroup || due.overdueTotal <= 0) {
        return (
            <Card className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#E7EFE6] text-[#1E4D2B]"><CheckCircle2 className="h-6 w-6" aria-hidden="true" /></span>
                <div className="min-w-0">
                    <p className="font-display text-lg font-extrabold text-[#13251A]">Estás al día</p>
                    <p className="text-sm text-[#4B5A50]">{due.next ? 'No tienes pagos atrasados.' : 'No tienes pagos pendientes en este ciclo.'}</p>
                </div>
            </Card>
        );
    }
    const parts = dueComposition(overdueGroup.lines);
    const since = due.overdueSince ? -daysUntil(due.overdueSince, today) : 0;
    return (
        <Card>
            <div className="flex items-center justify-between gap-2">
                <Eyebrow className="!text-[#C2412D]">Para ponerte al día</Eyebrow>
                {since > 0 && <span className="rounded-full bg-[#FBE4DE] px-2.5 py-1 text-xs font-bold text-[#8E2A1B]">{plural(since, 'día', 'días')} de atraso</span>}
            </div>
            <p className="mt-1.5 text-[#13251A]"><BigMoney value={due.overdueTotal} className="text-[38px]" /></p>
            <p className="mt-1 text-[13px] text-[#4B5A50]">{plural(due.overdueCount, 'pago atrasado', 'pagos atrasados')}{due.overdueSince ? ` desde el ${longDay(due.overdueSince, today)}` : ''}.</p>
            <CompositionBar parts={parts} />
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#4B5A50]">
                {parts.map((p) => (
                    <li key={p.key} className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />{p.label} <b className="font-bold text-[#13251A]">{fmtMoney2(p.amount)}</b>
                    </li>
                ))}
            </ul>
            {fineGrowth > 0 && (
                <p className="mt-3 flex items-center gap-2 rounded-2xl bg-[#FBF1EE] px-3 py-2.5 text-[13px] text-[#7A2618]">
                    <TrendingUp className="h-[18px] w-[18px] shrink-0 text-[#C2412D]" aria-hidden="true" />
                    <span>La multa sube <b>{fmtMoney2(fineGrowth)}</b> cada día que pasa.</span>
                </p>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2">
                <Link href={pagosHref} className="press flex min-h-12 items-center justify-center rounded-2xl bg-[#1E4D2B] px-3 text-sm font-extrabold text-[#F6F5F0]">Ver qué pagar</Link>
                <button type="button" onClick={onHowToPay} className="press min-h-12 rounded-2xl bg-[#EFEDE6] px-3 text-sm font-extrabold text-[#13251A]">Cómo pagar</button>
            </div>
        </Card>
    );
}

/** Inicio: el próximo vencimiento como una hoja de calendario. */
export function NextPayment({ due, today, pagosHref, onHowToPay, showHowToPay }: {
    due: DueSummary; today: string; pagosHref: string; onHowToPay: () => void; showHowToPay: boolean;
}) {
    const next = due.next;
    if (!next) return null;
    const group = due.groups.find((g) => g.dueDay === next.dueDay);
    const days = daysUntil(next.dueDay, today);
    const month = Number(next.dueDay.slice(5, 7)) - 1;
    const when = days === 0 ? 'vence hoy' : days === 1 ? 'mañana' : `en ${days} días`;
    const what = group ? conceptsInWords(group.lines) : '';
    return (
        <Card className="!p-3 sm:!p-4">
            <Link href={pagosHref} className="press flex items-center gap-3 rounded-2xl">
                <span className="flex h-[52px] w-12 shrink-0 flex-col items-center justify-center rounded-[14px] bg-[#F5ECD3]">
                    <span className="text-[10px] font-extrabold uppercase text-[#7A5B12]">{MONTH_SHORT[month]}</span>
                    <span className="font-display text-[22px] font-extrabold leading-none text-[#13251A]">{Number(next.dueDay.slice(8, 10))}</span>
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block font-bold text-[#13251A]">Próximo pago</span>
                    <span className="block text-[13px] leading-snug text-[#4B5A50]">{when}{what ? ` · ${what}` : ''}</span>
                </span>
                <span className="font-display text-xl font-extrabold text-[#13251A]">{fmtMoney2(next.total)}</span>
            </Link>
            {showHowToPay && (
                <button type="button" onClick={onHowToPay} className="press mt-2 min-h-11 w-full rounded-2xl bg-[#EFEDE6] text-sm font-extrabold text-[#13251A]">Cómo pagar</button>
            )}
        </Card>
    );
}

/** Anillo de progreso (capital devuelto), reutilizado en Inicio y Préstamo. */
export function ProgressRing({ pct, size = 64, stroke = 8, track = '#EFEDE6', color = '#C9A24A', children }: {
    pct: number; size?: number; stroke?: number; track?: string; color?: string; children?: React.ReactNode;
}) {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const len = Math.max(0, Math.min(100, pct)) / 100 * c;
    return (
        <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="absolute inset-0 -rotate-90">
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
                {len > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${len} ${c}`} className="ring-draw" style={{ ['--ring-len' as string]: `${len}` }} />}
            </svg>
            <span className="relative text-center">{children}</span>
        </span>
    );
}

/** Inicio: el préstamo en una línea con su anillo; el detalle vive en la sección Préstamo. */
export function LoanBrief({ loan, href }: { loan: LoanView; href: string }) {
    const s = summarizeLoan(loan);
    const next = s.nextInstallment;
    return (
        <Card className="!p-0">
            <Link href={href} className="press flex items-center gap-3 rounded-[26px] p-4 sm:p-5">
                <ProgressRing pct={loan.progress} size={64} stroke={8}>
                    <span className="font-display text-sm font-extrabold text-[#13251A]">{Math.round(loan.progress)}%</span>
                </ProgressRing>
                <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                        <Eyebrow>Mi préstamo</Eyebrow>
                        {s.overdueInstallments > 0
                            ? <span className="rounded-full bg-[#FBE4DE] px-2 py-0.5 text-[11px] font-bold text-[#8E2A1B]">Cuota atrasada</span>
                            : s.installmentsLeft === 0 && <span className="rounded-full bg-[#E7EFE6] px-2 py-0.5 text-[11px] font-bold text-[#1E4D2B]">Pagado</span>}
                    </span>
                    <span className="mt-0.5 block text-sm text-[#4B5A50]">
                        {s.installmentsLeft === 0
                            ? <>Devolviste los <b className="text-[#13251A]">{fmtMoney2(loan.original)}</b>.</>
                            : <>Te falta <b className="text-[#13251A]">{fmtMoney2(s.capitalLeft)}</b> de capital de {fmtMoney2(loan.original)} · {s.installmentsLeft === 1 ? '1 cuota' : `${s.installmentsLeft} cuotas`}{next ? `, la siguiente de ${monthName(Number(next.period.slice(5, 7)) - 1)}` : ''}.</>}
                    </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-[#4B5A50]" aria-hidden="true" />
            </Link>
        </Card>
    );
}
