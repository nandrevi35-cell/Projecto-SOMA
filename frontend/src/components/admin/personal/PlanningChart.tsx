"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { dayDiff, fmtBalance, formatDayShort } from "./format";
import type { PlanningProjection } from "./types";

// Colores validados con el validador de dataviz (modo claro, superficie blanca): línea azul de la
// planificación, ingreso esmeralda y gasto rosa oscuro (#be123c: el rosa-600 no separaba del verde
// para deuteranopía). Los marcadores además cambian de FORMA (▲ ingreso, ▼ gasto): nunca solo color.
const LINE = "#0284c7";
const INCOME = "#059669";
const EXPENSE = "#be123c";
const SHORTFALL_FILL = "rgba(190, 18, 60, 0.10)";

const HEIGHT = 220;
const PAD = { top: 12, right: 16, bottom: 30, left: 56 };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

const compactFormat = new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });
const compact = { format: (n: number) => (n < 0 ? `−${compactFormat.format(-n)}` : compactFormat.format(n)) };

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 100) / 100 || 0); // sin "-0"
  return ticks;
}

/** Saldo personal proyectado en el tiempo: escalones (el saldo se mantiene hasta el próximo cambio). */
export function PlanningChart({ projection, interestIncluded }: { projection: PlanningProjection; interestIncluded: boolean }) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const { today, until, points, events } = projection;
  const totalDays = Math.max(1, dayDiff(today, until));
  const innerW = width - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;

  const scale = useMemo(() => {
    const balances = points.map((p) => p.balance);
    let min = Math.min(0, ...balances);
    let max = Math.max(0, ...balances);
    if (min === max) max = min + 1;
    const pad = (max - min) * 0.12;
    min = min < 0 ? min - pad : 0;
    max += pad;
    const ticks = niceTicks(min, max);
    const lo = Math.min(min, ticks[0]);
    const hi = Math.max(max, ticks.at(-1)!);
    return { lo, hi, ticks: ticks.filter((t) => t >= lo && t <= hi) };
  }, [points]);

  const x = (date: string) => PAD.left + (Math.min(totalDays, Math.max(0, dayDiff(today, date))) / totalDays) * innerW;
  const y = (value: number) => PAD.top + ((scale.hi - value) / (scale.hi - scale.lo)) * innerH;
  const zeroY = y(0);
  const endX = PAD.left + innerW;

  // Escalones: horizontal hasta el día del siguiente punto, luego vertical.
  let line = `M ${x(points[0].date)} ${y(points[0].balance)}`;
  for (let i = 1; i < points.length; i++) line += ` H ${x(points[i].date)} V ${y(points[i].balance)}`;
  line += ` H ${endX}`;
  const area = `${line} V ${zeroY} H ${x(points[0].date)} Z`;

  // Etiquetas del eje X: el día 1 de cada mes, espaciadas para no chocar.
  const monthTicks = useMemo(() => {
    const ticks: string[] = [];
    const [ty, tm] = today.split("-").map(Number);
    for (let i = 1; i < 80; i++) {
      const d = new Date(Date.UTC(ty, tm - 1 + i, 1)).toISOString().slice(0, 10);
      if (d > until) break;
      ticks.push(d);
    }
    const every = Math.max(1, Math.ceil(ticks.length / Math.max(2, Math.floor(innerW / 70))));
    return ticks.filter((_, i) => i % every === 0);
  }, [today, until, innerW]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, typeof events>();
    for (const e of events) map.set(e.appliedOn, [...(map.get(e.appliedOn) ?? []), e]);
    return map;
  }, [events]);

  const negative = projection.lowest.balance < 0;
  const hovered = hover === null ? null : points[hover];
  const hoveredEvents = hovered ? eventsByDay.get(hovered.date) ?? [] : [];

  const onMove = (clientX: number, rect: DOMRect) => {
    const px = clientX - rect.left;
    const day = Math.round(((px - PAD.left) / innerW) * totalDays);
    let index = 0;
    for (let i = 0; i < points.length; i++) if (dayDiff(today, points[i].date) <= day) index = i;
    setHover(index);
  };

  const label = `Saldo personal proyectado desde ${fmtBalance(points[0].balance)} hoy hasta ${fmtBalance(projection.endBalance)} el ${formatDayShort(until)}${negative ? `; el punto más bajo es ${fmtBalance(projection.lowest.balance)} el ${formatDayShort(projection.lowest.date)}` : ""}.`;

  return (
    <div ref={ref} className="relative">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-xs font-semibold">
        <span className="text-slate-500">{events.some((e) => e.overdue) ? "Hoy, con lo vencido" : "Hoy"} · <span className="tabular-nums">{fmtBalance(points[0].balance)}</span></span>
        <span className="tabular-nums text-slate-700">{formatDayShort(until)} · {fmtBalance(projection.endBalance)}</span>
      </div>
      <svg
        role="img"
        aria-label={label}
        width={width}
        height={HEIGHT}
        className="block touch-pan-y select-none"
        onPointerMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHover(null)}
      >
        {/* cuadrícula recesiva */}
        {scale.ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={endX} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#94a3b8" : "#e2e8f0"} strokeWidth={1} strokeDasharray={t === 0 ? "4 4" : undefined} />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">{compact.format(t)}</text>
          </g>
        ))}
        {monthTicks.map((d) => (
          <text key={d} x={x(d)} y={HEIGHT - 8} textAnchor="middle" className="fill-slate-400 text-[11px]">
            {new Date(`${d}T12:00:00`).toLocaleDateString("es-EC", { month: "short", year: monthTicks.length > 6 ? "2-digit" : undefined }).replace(/\./g, "")}
          </text>
        ))}

        {/* zona de faltante: el área bajo cero, recortada */}
        <defs>
          <clipPath id="planning-below-zero"><rect x={PAD.left} y={zeroY} width={innerW} height={Math.max(0, PAD.top + innerH - zeroY)} /></clipPath>
          <clipPath id="planning-above-zero"><rect x={PAD.left} y={PAD.top} width={innerW} height={Math.max(0, zeroY - PAD.top)} /></clipPath>
        </defs>
        <path d={area} fill="rgba(2, 132, 199, 0.08)" clipPath="url(#planning-above-zero)" />
        {negative && <path d={area} fill={SHORTFALL_FILL} clipPath="url(#planning-below-zero)" />}
        <path d={line} fill="none" stroke={LINE} strokeWidth={2} strokeLinejoin="round" />

        {/* marcadores de lo planificado (forma + color), con anillo del color de la superficie */}
        {[...eventsByDay.entries()].map(([day, list]) => {
          const last = list.at(-1)!;
          const cx = x(day);
          const cy = y(last.balanceAfter);
          const income = list.every((e) => e.kind === "income");
          const mixed = !income && list.some((e) => e.kind === "income");
          const s = 5.5;
          const shape = income ? `M ${cx} ${cy - s} L ${cx + s} ${cy + s * 0.8} L ${cx - s} ${cy + s * 0.8} Z` : `M ${cx} ${cy + s} L ${cx + s} ${cy - s * 0.8} L ${cx - s} ${cy - s * 0.8} Z`;
          return <path key={day} d={shape} fill={income ? INCOME : EXPENSE} stroke="#ffffff" strokeWidth={2} strokeLinejoin="round" opacity={mixed ? 0.85 : 1} />;
        })}

        {/* etiqueta directa del punto más bajo si hay faltante (hoy y el final van arriba, en HTML, para que no se encimen en el celular) */}
        {negative && (
          <g>
            <circle cx={x(projection.lowest.date)} cy={y(projection.lowest.balance)} r={4} fill={EXPENSE} stroke="#fff" strokeWidth={2} />
            <text x={Math.min(endX - 4, Math.max(PAD.left + 4, x(projection.lowest.date)))} y={Math.min(PAD.top + innerH - 4, y(projection.lowest.balance) + 18)} textAnchor={x(projection.lowest.date) > endX - 120 ? "end" : x(projection.lowest.date) < PAD.left + 120 ? "start" : "middle"} className="fill-rose-800 text-[11px] font-semibold">
              Faltante {fmtBalance(-projection.lowest.balance)}
            </text>
          </g>
        )}

        {/* capa de hover: retícula + punto */}
        {hovered && (
          <g pointerEvents="none">
            <line x1={x(hovered.date)} x2={x(hovered.date)} y1={PAD.top} y2={PAD.top + innerH} stroke="#64748b" strokeWidth={1} strokeDasharray="3 3" />
            <circle cx={x(hovered.date)} cy={y(hovered.balance)} r={5} fill={LINE} stroke="#fff" strokeWidth={2} />
          </g>
        )}
      </svg>

      {hovered && (
        <div
          className="pointer-events-none absolute z-10 w-56 rounded-xl bg-slate-900 px-3 py-2.5 text-xs text-white shadow-lg"
          style={{ top: 28, left: Math.min(width - 232, Math.max(0, x(hovered.date) + 12)) }}
        >
          <p className="font-semibold capitalize">{formatDayShort(hovered.date)}</p>
          <p className="mt-1 flex justify-between gap-3"><span className="text-slate-300">Saldo proyectado</span><span className={`font-semibold tabular-nums ${hovered.balance < 0 ? "text-rose-300" : ""}`}>{fmtBalance(hovered.balance)}</span></p>
          {hoveredEvents.map((e) => (
            <p key={e.id} className="mt-1 flex justify-between gap-3">
              <span className="truncate text-slate-300">{e.kind === "income" ? "▲" : "▼"} {e.description}</span>
              <span className="tabular-nums">{e.kind === "income" ? "+" : "−"}{fmtBalance(e.amount)}</span>
            </p>
          ))}
          {hoveredEvents.length === 0 && hover !== 0 && interestIncluded && <p className="mt-1 text-slate-400">Solo suma el interés</p>}
        </div>
      )}

      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500" aria-label="Leyenda">
        <li className="flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-4 rounded" style={{ background: LINE }} />Saldo personal proyectado</li>
        <li className="flex items-center gap-1.5"><span aria-hidden style={{ color: INCOME }}>▲</span>Ingreso planificado</li>
        <li className="flex items-center gap-1.5"><span aria-hidden style={{ color: EXPENSE }}>▼</span>Gasto planificado</li>
        {negative && <li className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-4 rounded-sm" style={{ background: SHORTFALL_FILL, outline: `1px solid ${EXPENSE}33` }} />Bajo cero: dinero que falta</li>}
      </ul>
    </div>
  );
}
