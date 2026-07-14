"use client";

import { useState } from 'react';
import { SavingsPoint, fmtMoney2 } from '@/lib/memberFinance';
import { TrendingUp } from 'lucide-react';

// Crecimiento del ahorro acumulado: una sola serie (hue secuencial emerald),
// área + línea, con crosshair/tooltip por punto. Sin leyenda (el título nombra
// la serie). SVG responsivo (viewBox) — el ancho lo pone el contenedor.
const W = 720, H = 240, PAD_L = 12, PAD_R = 12, PAD_T = 16, PAD_B = 28;
const EMERALD = '#059669';

export default function SavingsChart({ points }: { points: SavingsPoint[] }) {
    const [hover, setHover] = useState<number | null>(null);

    if (points.length === 0) {
        return (
            <ChartShell>
                <div className="h-[200px] flex flex-col items-center justify-center text-slate-400 gap-2">
                    <TrendingUp className="w-8 h-8 text-slate-300" />
                    <p className="font-bold text-sm">Aún no registras ahorro pagado</p>
                    <p className="text-xs">Tus cuotas y agasajos pagados aparecerán aquí como una curva de crecimiento.</p>
                </div>
            </ChartShell>
        );
    }

    const max = Math.max(...points.map((p) => p.cumulative), 1);
    const innerW = W - PAD_L - PAD_R;
    const innerH = H - PAD_T - PAD_B;
    const n = points.length;
    const x = (i: number) => PAD_L + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
    const y = (v: number) => PAD_T + innerH - (v / max) * innerH;

    const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(p.cumulative)}`).join(' ');
    const areaPath = `${linePath} L ${x(n - 1)} ${PAD_T + innerH} L ${x(0)} ${PAD_T + innerH} Z`;

    const total = points[points.length - 1].cumulative;

    return (
        <ChartShell total={total}>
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
                        <linearGradient id="savGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={EMERALD} stopOpacity="0.28" />
                            <stop offset="100%" stopColor={EMERALD} stopOpacity="0.02" />
                        </linearGradient>
                    </defs>
                    <path d={areaPath} fill="url(#savGrad)" />
                    <path d={linePath} fill="none" stroke={EMERALD} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                    {hover !== null && (
                        <line x1={x(hover)} y1={PAD_T} x2={x(hover)} y2={PAD_T + innerH} stroke="#94a3b8" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                    )}
                    {points.map((p, i) => (
                        <circle key={p.period} cx={x(i)} cy={y(p.cumulative)} r={hover === i ? 5 : 3.5}
                            fill="#fff" stroke={EMERALD} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                    ))}
                </svg>
                {/* Etiquetas de mes (recesivas) */}
                <div className="flex justify-between mt-1 px-1">
                    {points.map((p, i) => (
                        <span key={p.period} className={`text-[10px] font-bold ${hover === i ? 'text-emerald-700' : 'text-slate-400'} ${n > 8 && i % 2 !== 0 ? 'opacity-0' : ''}`}>
                            {p.label}
                        </span>
                    ))}
                </div>
                {hover !== null && (
                    <div className="absolute -top-2 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-xs font-bold px-3 py-1.5 rounded-lg shadow-lg pointer-events-none whitespace-nowrap">
                        {points[hover].label}: {fmtMoney2(points[hover].cumulative)}
                        <span className="text-emerald-300 ml-2">+{fmtMoney2(points[hover].monthly)}</span>
                    </div>
                )}
            </div>
        </ChartShell>
    );
}

function ChartShell({ children, total }: { children: React.ReactNode; total?: number }) {
    return (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
            <div className="flex items-start justify-between mb-4">
                <div>
                    <h3 className="font-black text-slate-900 text-lg tracking-tight flex items-center gap-2">
                        <TrendingUp className="w-5 h-5 text-emerald-600" /> Crecimiento de mi ahorro
                    </h3>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">Acumulado por mes</p>
                </div>
                {total !== undefined && (
                    <div className="text-right">
                        <p className="text-2xl font-black text-emerald-700 tabular-nums">{fmtMoney2(total)}</p>
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total ahorrado</p>
                    </div>
                )}
            </div>
            {children}
        </div>
    );
}
