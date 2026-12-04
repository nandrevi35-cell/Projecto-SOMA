"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { dayDiff, fmtBalance, formatDayShort } from "./format";
import type { BalancePoint } from "./statement";

// Saldo en el tiempo: una sola serie, así que no lleva leyenda (el título la nombra). Línea de
// 2px en escalones (el saldo se mantiene hasta el siguiente movimiento), sin relleno: el eje no
// empieza en cero para que se vean los cambios, y un área recortada exageraría la caída.
// Colores de marca: verde bosque sobre claro; crema y dorado sobre el fondo verde del saldo.
const THEMES = {
  light: { line: "#1E4D2B", grid: "#E3E8E4", axis: "#6B7A70", dot: "#C9A24A", ring: "#FFFFFF", cross: "#6B7A70" },
  dark: { line: "#F6F5F0", grid: "rgba(246,245,240,0.14)", axis: "rgba(246,245,240,0.62)", dot: "#C9A24A", ring: "#1E4D2B", cross: "rgba(246,245,240,0.5)" },
};

function useWidth<T extends HTMLElement>(initial: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(200, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

const compactFormat = new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });
const wholeFormat = new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
/** Etiqueta corta del eje; si dos marcas se leerían igual ("$2,4 K" y "$2,4 K"), usa el número entero. */
const axisLabels = (ticks: number[]) => {
  const pick = (format: Intl.NumberFormat) => ticks.map((n) => (n < 0 ? `−${format.format(-n)}` : format.format(n)));
  const short = pick(compactFormat);
  return new Set(short).size === short.length ? short : pick(wholeFormat);
};

function niceTicks(min: number, max: number, count = 3): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 100) / 100 || 0);
  return ticks;
}

export function BalanceChart({ points, until, height = 180, theme = "light", ariaLabel, describe }: {
  points: BalancePoint[];
  /** Último día del eje (por defecto, el último punto). */
  until?: string;
  height?: number;
  theme?: "light" | "dark";
  ariaLabel: string;
  /** Texto extra del tooltip para un día (p. ej. lo que entró y salió). */
  describe?: (date: string) => string | null;
}) {
  const { ref, width } = useWidth<HTMLDivElement>(320);
  const [hover, setHover] = useState<number | null>(null);
  const colors = THEMES[theme];
  const first = points[0]?.date ?? "";
  const last = until && until > (points.at(-1)?.date ?? "") ? until : points.at(-1)?.date ?? first;
  const totalDays = Math.max(1, dayDiff(first, last));
  const pad = { top: 12, right: 10, bottom: 24, left: 52 };
  const innerW = Math.max(10, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;

  const scale = useMemo(() => {
    const values = points.map((p) => p.balance);
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (lo === hi) { lo -= 1; hi += 1; }
    const margin = (hi - lo) * 0.15;
    const ticks = niceTicks(lo - margin, hi + margin);
    return { lo: Math.min(lo - margin, ticks[0]), hi: Math.max(hi + margin, ticks.at(-1)!), ticks };
  }, [points]);

  const tickLabels = axisLabels(scale.ticks);
  if (points.length === 0) return null;

  const x = (date: string) => pad.left + (Math.min(totalDays, Math.max(0, dayDiff(first, date))) / totalDays) * innerW;
  const y = (value: number) => pad.top + ((scale.hi - value) / (scale.hi - scale.lo)) * innerH;
  const endX = pad.left + innerW;

  let line = `M ${x(points[0].date)} ${y(points[0].balance)}`;
  for (let i = 1; i < points.length; i++) line += ` H ${x(points[i].date)} V ${y(points[i].balance)}`;
  line += ` H ${endX}`;

  // Marcas del eje X: el día 1 de cada mes si hay varios meses; si es un solo mes, algunos días.
  const xTicks: string[] = [];
  if (totalDays > 40) {
    const [fy, fm] = first.split("-").map(Number);
    for (let i = 0; i < 40; i++) {
      const d = new Date(Date.UTC(fy, fm - 1 + i, 1)).toISOString().slice(0, 10);
      if (d > last) break;
      if (d >= first) xTicks.push(d);
    }
  } else {
    const step = totalDays > 20 ? 7 : Math.max(1, Math.ceil(totalDays / 4));
    for (let i = 0; i <= totalDays; i += step) {
      const d = new Date(Date.UTC(+first.slice(0, 4), +first.slice(5, 7) - 1, +first.slice(8, 10) + i)).toISOString().slice(0, 10);
      xTicks.push(d);
    }
  }
  const every = Math.max(1, Math.ceil(xTicks.length / Math.max(2, Math.floor(innerW / 56))));
  const shownTicks = xTicks.filter((_, i) => i % every === 0);
  const tickLabel = (d: string) => totalDays > 40
    ? new Date(`${d}T12:00:00`).toLocaleDateString("es-EC", { month: "short" }).replace(/\./g, "")
    : String(Number(d.slice(8, 10)));

  const hovered = hover === null ? null : points[hover];
  const onMove = (clientX: number, rect: DOMRect) => {
    const day = Math.round(((clientX - rect.left - pad.left) / innerW) * totalDays);
    let index = 0;
    for (let i = 0; i < points.length; i++) if (dayDiff(first, points[i].date) <= day) index = i;
    setHover(index);
  };
  const end = points.at(-1)!;
  const detail = hovered && describe ? describe(hovered.date) : null;

  return (
    <div ref={ref} className="relative">
      <svg
        role="img"
        aria-label={ariaLabel}
        width={width}
        height={height}
        className="block touch-pan-y select-none"
        onPointerMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHover(null)}
      >
        {scale.ticks.map((t, i) => (
          <g key={t}>
            <line x1={pad.left} x2={endX} y1={y(t)} y2={y(t)} stroke={colors.grid} strokeWidth={1} />
            <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fill={colors.axis} className="text-[11px] tabular-nums">{tickLabels[i]}</text>
          </g>
        ))}
        {shownTicks.map((d) => (
          <text key={d} x={x(d)} y={height - 6} textAnchor="middle" fill={colors.axis} className="text-[11px] capitalize">{tickLabel(d)}</text>
        ))}
        <path d={line} fill="none" stroke={colors.line} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={endX} cy={y(end.balance)} r={4.5} fill={colors.dot} stroke={colors.ring} strokeWidth={2} />
        {hovered && (
          <g pointerEvents="none">
            <line x1={x(hovered.date)} x2={x(hovered.date)} y1={pad.top} y2={pad.top + innerH} stroke={colors.cross} strokeWidth={1} strokeDasharray="3 3" />
            <circle cx={x(hovered.date)} cy={y(hovered.balance)} r={5} fill={colors.line} stroke={colors.ring} strokeWidth={2} />
          </g>
        )}
      </svg>
      {hovered && (
        <div
          className="pointer-events-none absolute z-10 w-48 rounded-xl bg-[#13251A] px-3 py-2 text-xs text-white shadow-lg"
          style={{ top: 0, left: Math.min(width - 196, Math.max(0, x(hovered.date) + 10)) }}
        >
          <p className="font-semibold capitalize">{formatDayShort(hovered.date)}</p>
          <p className="mt-0.5 flex justify-between gap-3"><span className="text-white/70">Saldo</span><span className="font-semibold tabular-nums">{fmtBalance(hovered.balance)}</span></p>
          {detail && <p className="mt-0.5 text-white/70">{detail}</p>}
        </div>
      )}
    </div>
  );
}
