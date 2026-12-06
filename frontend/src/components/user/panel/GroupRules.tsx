"use client";

import { CONCEPTS, calculateFineFromDays, fmtMoney2, getFineConfig } from '@/lib/memberFinance';
import { buildGroupRules, describeFineRule, fineCurve } from '@/lib/memberPanel';
import { Card, Eyebrow, textOn } from './ui';

// Cada regla lleva el color de su concepto (el mismo que en Pagos e Inicio).
const RULE_COLOR: Record<string, string> = {
    fees: CONCEPTS.fee.color,
    agasajo: CONCEPTS.agasajo.color,
    adminFee: CONCEPTS.admin.color,
    loans: CONCEPTS.capital.color,
    failedMonths: CONCEPTS.fine.color,
};

/** Grupo: las reglas que generan cada cargo y cada multa, en lenguaje simple. */
export default function GroupRules({ config, cycleYear, failedMonthsLimit }: { config: unknown; cycleYear?: number | string; failedMonthsLimit?: number }) {
    const rules = buildGroupRules(config, failedMonthsLimit);
    if (rules.length === 0) return null;
    return (
        <Card>
            <Eyebrow>Reglas del grupo{cycleYear ? ` · ciclo ${cycleYear}` : ''}</Eyebrow>
            <ul className="mt-3 space-y-4">
                {rules.map((rule) => {
                    const color = RULE_COLOR[rule.key] ?? '#1E4D2B';
                    return (
                        <li key={rule.key} className="flex items-start gap-3">
                            <span className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-2xl px-2 font-display text-sm font-extrabold" style={{ background: color, color: textOn(color) }}>{rule.badge}</span>
                            <div className="text-[15px] leading-relaxed text-[#4B5A50]">
                                <b className="text-[#13251A]">{rule.title}</b>
                                <p>{rule.text}</p>
                            </div>
                        </li>
                    );
                })}
            </ul>
            <p className="mt-4 text-sm text-[#4B5A50]">El ciclo va de enero a diciembre. Al cierre, el grupo devuelve el ahorro y reparte el interés ganado.</p>
        </Card>
    );
}

/**
 * «Si te atrasas»: cómo crece la multa de una cuota según los días de atraso, con la fórmula
 * del grupo (la misma que cobra Pagos). `todayDays`, si el socio tiene una cuota atrasada,
 * marca dónde está hoy en la curva.
 */
interface FineCurveConfig {
    fees?: { enabled?: boolean; amount?: number | string; [key: string]: unknown };
    loans?: { enabled?: boolean; [key: string]: unknown };
}

export function FineCurveCard({ config: raw, todayDays }: { config: unknown; todayDays?: number }) {
    const config = (raw ?? {}) as FineCurveConfig;
    const fees = config.fees;
    const base = Number(fees?.amount) || 0;
    if (!fees?.enabled || base <= 0) return null;
    const fineConfig = getFineConfig('fee', config);
    const curve = fineCurve(base, (b, d) => calculateFineFromDays(b, d, fineConfig));
    const max = Math.max(...curve.map((p) => p.fine));
    if (max <= 0) return null;

    const W = 315, H = 120, left = 34, right = 305, top = 20, bottom = 90;
    const step = max <= 4 ? 1 : max <= 10 ? 2 : max <= 40 ? 10 : 50;
    const yMax = Math.ceil(max / step) * step;
    const x = (day: number) => left + ((day - 1) / (curve.length - 1)) * (right - left);
    const y = (v: number) => bottom - (v / yMax) * (bottom - top);
    const line = curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)} ${y(p.fine).toFixed(1)}`).join(' ');
    const first = curve[0];
    const last = curve[curve.length - 1];
    const marker = todayDays && todayDays >= 1 && todayDays <= curve.length ? curve[todayDays - 1] : null;
    const ticks = [0, yMax / 2, yMax];
    const loans = config.loans?.enabled ? ` En préstamos: ${describeFineRule(config.loans, 'del interés').replace(/^./, (c) => c.toLowerCase())}` : '';

    return (
        <Card>
            <p className="font-display text-lg font-extrabold text-[#13251A]">Si te atrasas</p>
            <p className="text-[13px] text-[#4B5A50]">Multa de una cuota de {fmtMoney2(base)} según los días de atraso</p>
            <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-auto w-full" role="img" aria-label={`La multa de una cuota de ${fmtMoney2(base)} va de ${fmtMoney2(first.fine)} el primer día a ${fmtMoney2(last.fine)} a los ${last.day} días`}>
                <g stroke="#EFEDE6" strokeWidth="1">{ticks.map((t) => <line key={t} x1={left} x2={right} y1={y(t)} y2={y(t)} />)}</g>
                <g fontSize="10" fill="#6B776F" textAnchor="end">{ticks.map((t) => <text key={t} x={left - 6} y={y(t) + 3}>${t}</text>)}</g>
                <path d={`${line} L${right} ${bottom} L${left} ${bottom} Z`} fill="#C2412D" opacity="0.08" />
                <path d={line} fill="none" stroke="#C2412D" strokeWidth="2.5" strokeLinejoin="round" />
                <circle cx={x(first.day)} cy={y(first.fine)} r="4.5" fill="#C2412D" stroke="#fff" strokeWidth="2" />
                <circle cx={x(last.day)} cy={y(last.fine)} r="4.5" fill="#C2412D" stroke="#fff" strokeWidth="2" />
                {marker && (
                    <g>
                        <line x1={x(marker.day)} x2={x(marker.day)} y1={bottom} y2={y(marker.fine)} stroke="#13251A" strokeDasharray="3 3" />
                        <circle cx={x(marker.day)} cy={y(marker.fine)} r="5" fill="#13251A" stroke="#fff" strokeWidth="2" />
                        <text x={Math.min(Math.max(x(marker.day), left + 30), right - 30)} y={y(marker.fine) - 8} textAnchor="middle" fontSize="11" fontWeight="700" fill="#13251A">hoy {fmtMoney2(marker.fine)}</text>
                    </g>
                )}
                <g fontSize="10" fill="#6B776F">
                    <text x={left} y={H - 14}>día 1 · {fmtMoney2(first.fine)}</text>
                    <text x={right} y={H - 14} textAnchor="end">día {last.day} · {fmtMoney2(last.fine)}</text>
                </g>
            </svg>
            <p className="mt-1 text-[13px] text-[#4B5A50]">{describeFineRule(fees)}{loans}</p>
        </Card>
    );
}
