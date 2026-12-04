"use client";

// Sistema visual de "Gestión personal". Una sola fuente de verdad para color, superficie y
// tipografía, de modo que ninguna pantalla vuelva a inventar su propio estilo.
//
//   Superficies  blanco sobre fondo slate-50, anillo fino (no borde grueso), sombra mínima.
//   Color        cada concepto tiene SU color y no lo comparte:
//                  esmeralda = marca / ingresos · rosa = gastos · ámbar = por pagar / atención
//                  violeta = por cobrar · turquesa = interés
//   Números      siempre `tabular-nums` para que las columnas alineen.
//   Etiquetas    micro-etiquetas en mayúsculas con espaciado; el dato es lo grande.

import { ReactNode, useEffect, useRef } from "react";
import { X } from "lucide-react";

export type Tone = "emerald" | "rose" | "amber" | "violet" | "teal" | "slate" | "sky";

export const TONES: Record<Tone, { soft: string; text: string; ring: string; solid: string; bar: string }> = {
  emerald: { soft: "bg-emerald-50", text: "text-emerald-700", ring: "ring-emerald-600/15", solid: "bg-emerald-600", bar: "bg-emerald-500" },
  rose: { soft: "bg-rose-50", text: "text-rose-700", ring: "ring-rose-600/15", solid: "bg-rose-600", bar: "bg-rose-500" },
  amber: { soft: "bg-amber-50", text: "text-amber-800", ring: "ring-amber-600/20", solid: "bg-amber-500", bar: "bg-amber-500" },
  violet: { soft: "bg-violet-50", text: "text-violet-700", ring: "ring-violet-600/15", solid: "bg-violet-600", bar: "bg-violet-500" },
  teal: { soft: "bg-teal-50", text: "text-teal-700", ring: "ring-teal-600/15", solid: "bg-teal-600", bar: "bg-teal-500" },
  sky: { soft: "bg-sky-50", text: "text-sky-700", ring: "ring-sky-600/15", solid: "bg-sky-600", bar: "bg-sky-500" },
  slate: { soft: "bg-slate-100", text: "text-slate-600", ring: "ring-slate-500/15", solid: "bg-slate-600", bar: "bg-slate-400" },
};

// ----------------------------------------------------------------------------- botones
const btn = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
export const btnPrimary = `${btn} bg-emerald-600 text-white shadow-sm hover:bg-emerald-700`;
export const btnSecondary = `${btn} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50`;
export const btnGhost = `${btn} text-slate-600 hover:bg-slate-100`;
export const btnDanger = `${btn} bg-rose-600 text-white hover:bg-rose-700`;
export const btnTiny = "inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50";

export const inputClass = "w-full rounded-xl bg-white px-3.5 py-2.5 text-sm text-slate-900 ring-1 ring-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500";

// ------------------------------------------------------------------------- superficies
export function Panel({ title, description, action, children, className = "", flush = false }: {
  title?: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={`rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06] ${className}`}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={flush ? "" : "p-5 sm:p-6"}>{children}</div>
    </section>
  );
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 ${className}`}>{children}</p>;
}

export function Stat({ label, value, hint, icon, tone = "slate", valueClass = "" }: {
  label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: Tone; valueClass?: string;
}) {
  const t = TONES[tone];
  return (
    <div className="rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06] sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <Eyebrow>{label}</Eyebrow>
        {icon && <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${t.soft} ${t.text}`}>{icon}</span>}
      </div>
      <p className={`mt-3 text-2xl font-semibold tabular-nums tracking-tight text-slate-900 ${valueClass}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Badge({ tone = "slate", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  const t = TONES[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${t.soft} ${t.text} ${t.ring} ${className}`}>
      {children}
    </span>
  );
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon && <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">{icon}</span>}
      <p className="font-semibold text-slate-700">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------- controles
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-50 ${checked ? "bg-emerald-600" : "bg-slate-300"}`}
    >
      <span className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : ""}`} />
    </button>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block">
      <span className="mb-1.5 block text-xs font-semibold text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: { value: T; label: string }[]; value: T; onChange: (next: T) => void; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xl bg-slate-100 p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition sm:min-h-8 sm:text-xs ${value === option.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------------ gráfico
/** Barras simples en SVG: el proyecto no trae una librería de gráficos. */
export function SparkBars({ values, labels, tone = "teal", height = 64, ariaLabel }: {
  values: number[]; labels?: string[]; tone?: Tone; height?: number; ariaLabel: string;
}) {
  const max = Math.max(...values, 0.01);
  const fill = { teal: "#14b8a6", emerald: "#10b981", violet: "#8b5cf6", amber: "#f59e0b", rose: "#f43f5e", sky: "#0ea5e9", slate: "#94a3b8" }[tone];
  const gap = 4;
  const width = values.length * 14 + (values.length - 1) * gap;
  return (
    <svg role="img" aria-label={ariaLabel} viewBox={`0 0 ${Math.max(width, 1)} ${height}`} className="w-full" preserveAspectRatio="none" style={{ height }}>
      {values.map((value, index) => {
        const barHeight = Math.max(3, (value / max) * (height - 4));
        return (
          <rect key={index} x={index * (14 + gap)} y={height - barHeight} width={14} height={barHeight} rx={4} fill={fill} opacity={index === values.length - 1 ? 1 : 0.55}>
            {labels?.[index] && <title>{labels[index]}</title>}
          </rect>
        );
      })}
    </svg>
  );
}

// -------------------------------------------------------------------------------- modal
/**
 * Diálogo accesible: bloquea el scroll, atrapa el foco, cierra con Escape y devuelve el foco
 * al elemento que lo abrió. (Misma contención que tenía la pantalla anterior.)
 */
export function Modal({ title, subtitle, onClose, children, busy = false, wide = false }: {
  title: string; subtitle?: string; onClose: () => void; children: ReactNode; busy?: boolean; wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () => Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? []);
    (focusable().find((el) => el.tagName === "INPUT" || el.tagName === "SELECT") ?? focusable()[0])?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) { onClose(); return; }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl sm:p-7 ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} disabled={busy} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
