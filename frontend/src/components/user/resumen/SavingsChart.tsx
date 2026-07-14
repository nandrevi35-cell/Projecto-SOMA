"use client";

import { useState } from 'react';
import { StackedSavingsPoint, fmtMoney2, CONCEPTS } from '@/lib/memberFinance';
import { TrendingUp } from 'lucide-react';

// Crecimiento del ahorro acumulado, DIFERENCIANDO cuota vs agasajo (dos áreas
// apiladas). Crosshair + tooltip por punto con el desglose. SVG responsivo.
const W = 720, H = 240, PAD_L = 12, PAD_R = 12, PAD_T = 16, PAD_B = 8;
const CUOTA = CONCEPTS.fee.color;      // emerald
const AGASAJO = CONCEPTS.agasajo.color; // violet

export default function SavingsChart({ points }: { points: StackedSavingsPoint[] }) {
    const [hover, setHover] = useState<number | null>(null);

    const hasAgasajo = points.some((p) => p.cumAgasajo > 0);
    const total = points.length ? points[points.length - 1].cumTotal : 0;

    return (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
            <div className="flex items-start justify-between mb-4 gap-3">
                <div>
                    <h3 className="font-black text-slate-900 text-lg tracking-tight flex items-center gap-2">
                        <TrendingUp className="w-5 h-5 text-emerald-600" /> Crecimiento de mi ahorro
                    </h3>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">Acumulado por mes</p>
                </div>
                <div className="text-right shrink-0">
                    <p className="text-2xl font-black text-emerald-700 tabular-nums">{fmtMoney2(total)}</p>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total ahorrado</p>
                </div>
            </div>

            {points.length === 0 ? (
                <div className="h-[180px] flex flex-col items-center justify-center text-slate-400 gap-2 text-center">
                    <TrendingUp className="w-8 h-8 text-slate-300" />
                    <p className="font-bold text-sm">Aún no registras ahorro pagado</p>
                    <p className="text-xs max-w-xs">Tus cuotas y agasajos pagados aparecerán aquí como una curva de crecimiento.</p>
                </div>
            ) : (
                <Plot points={points} hover={hover} setHover={setHover} hasAgasajo={hasAgasajo} />
            )}

            {/* Leyenda diferenciada con el monto acumulado de cada serie */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 pt-4 border-t border-slate-100">
                <Legend color={CUOTA} label="Cuota mensual" value={points.length ? fmtMoney2(points[points.length - 1].cumCuota) : undefined} />
                {hasAgasajo && <Legend color={AGASAJO} label="Agasajo" value={fmtMoney2(points[points.length - 1].cumAgasajo)} />}
            </div>
        </div>
    );
}

function Plot({ points, hover, setHover, hasAgasajo }: {
    points: StackedSavingsPoint[]; hover: number | null; setHover: (n: number | null) => void; hasAgasajo: boolean;
}) {
    const max = Math.max(...points.map((p) => p.cumTotal), 1);
    const innerW = W - PAD_L - PAD_R;
    const innerH = H - PAD_T - PAD_B;
    const n = points.length;
    const x = (i: number) => PAD_L + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
    const y = (v: number) => PAD_T + innerH - (v / max) * innerH;

    // Área inferior = cuota; área superior (entre cuota y total) = agasajo.
    const cuotaLine = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(p.cumCuota)}`).join(' ');
    const totalLine = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(p.cumTotal)}`).join(' ');
    const baseY = PAD_T + innerH;
    const cuotaArea = `${cuotaLine} L ${x(n - 1)} ${baseY} L ${x(0)} ${baseY} Z`;
    const agasajoArea = hasAgasajo
        ? `${totalLine} ${points.slice().reverse().map((p, i) => `L ${x(n - 1 - i)} ${y(p.cumCuota)}`).join(' ')} Z`
        : '';

    return (
        <div className="relative">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" preserveAspectRatio="none"
                onMouseLeave={() => setHover(null)}
                onMouseMove={(e) => {
                    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
                    const px = ((e.clientX - rect.left) / rect.width) * W;
                    let best = 0, bestD = Infinity;
                    points.forEach((_, i) => { const d = Math.abs(x(i) - px); if (d < bestD) { bestD = d; best = i; } });
                    setHover(best);
                }}>
                <defs>
                    <linearGradient id="cuotaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CUOTA} stopOpacity="0.30" />
                        <stop offset="100%" stopColor={CUOTA} stopOpacity="0.03" />
                    </linearGradient>
                </defs>
                {hasAgasajo && <path d={agasajoArea} fill={AGASAJO} fillOpacity={0.22} />}
                <path d={cuotaArea} fill="url(#cuotaGrad)" />
                {hasAgasajo && <path d={totalLine} fill="none" stroke={AGASAJO} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
                <path d={cuotaLine} fill="none" stroke={CUOTA} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                {hover !== null && (
                    <line x1={x(hover)} y1={PAD_T} x2={x(hover)} y2={baseY} stroke="#94a3b8" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                )}
                {points.map((p, i) => (
                    <circle key={p.period} cx={x(i)} cy={y(p.cumTotal)} r={hover === i ? 5 : 3.5}
                        fill="#fff" stroke={hasAgasajo ? AGASAJO : CUOTA} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                ))}
            </svg>

            <div className="flex justify-between mt-1 px-1">
                {points.map((p, i) => (
                    <span key={p.period} className={`text-[10px] font-bold ${hover === i ? 'text-emerald-700' : 'text-slate-400'} ${n > 8 && i % 2 !== 0 ? 'opacity-0' : ''}`}>{p.label}</span>
                ))}
            </div>

            {hover !== null && (
                <div className="absolute -top-2 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-xs font-bold px-3 py-2 rounded-lg shadow-lg pointer-events-none whitespace-nowrap">
                    <p className="text-slate-300 text-[10px] uppercase tracking-widest mb-1">{points[hover].label}</p>
                    <p className="flex items-center gap-2"><span className="w-2 h-2 rounded-full" style={{ background: CUOTA }} /> Cuotas: {fmtMoney2(points[hover].cumCuota)}</p>
                    {hasAgasajo && <p className="flex items-center gap-2 mt-0.5"><span className="w-2 h-2 rounded-full" style={{ background: AGASAJO }} /> Agasajo: {fmtMoney2(points[hover].cumAgasajo)}</p>}
                </div>
            )}
        </div>
    );
}

function Legend({ color, label, value }: { color: string; label: string; value?: string }) {
    return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
            <span className="w-3 h-3 rounded-sm" style={{ background: color }} /> {label}
            {value && <span className="text-slate-900 font-black tabular-nums">{value}</span>}
        </span>
    );
}
