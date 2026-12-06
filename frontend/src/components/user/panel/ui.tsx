"use client";

import { useEffect, useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { DotTexture } from '@/components/capital/visuals';

// Piezas visuales compartidas por las 4 secciones del socio (Inicio, Pagos, Préstamo, Grupo).
// Lenguaje de marca (Dic 2026, el mismo de «Mi capital trabajando»): fondo papel #F6F5F0,
// tarjetas blancas redondeadas, encabezados verde bosque con textura de puntos dorados,
// números en `font-display` (Bricolage Grotesque) y tinta #13251A.

export const INK = '#13251A';
export const MUTED = '#4B5A50';

export function Card({ children, className = '', tone = 'plain' }: { children: ReactNode; className?: string; tone?: 'plain' | 'danger' | 'good' | 'warn' | 'soft' }) {
    const tones = {
        plain: 'bg-white',
        danger: 'bg-white',
        good: 'bg-white',
        warn: 'bg-[#F5ECD3]',
        soft: 'bg-[#E7EFE6]',
    };
    return <section className={`rounded-[26px] p-4 text-[#13251A] shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)] sm:p-6 ${tones[tone]} ${className}`}>{children}</section>;
}

/** Encabezado verde bosque con la textura de puntos dorados de la marca. */
export function Hero({ children, className = '' }: { children: ReactNode; className?: string }) {
    return (
        <section className={`relative overflow-hidden rounded-[28px] bg-[#1E4D2B] p-5 text-[#F6F5F0] sm:p-7 ${className}`}>
            <DotTexture />
            <div className="relative">{children}</div>
        </section>
    );
}

export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <p className={`text-[11.5px] font-bold uppercase tracking-[0.1em] text-[#4B5A50] ${className}`}>{children}</p>;
}

/** Número grande de marca: la parte entera fuerte y los centavos más chicos. */
export function BigMoney({ value, className = '' }: { value: number; className?: string }) {
    const [whole, cents] = (Number(value) || 0).toFixed(2).split('.');
    return <span className={`font-display font-extrabold leading-none tracking-tight ${className}`}>${Number(whole).toLocaleString('en-US')}<span className="text-[0.5em] opacity-70">.{cents}</span></span>;
}

/** Encabezado de una sección de pantalla (solo en escritorio aparece grande). */
export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
    return (
        <header className="mb-1">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#13251A] md:text-3xl">{title}</h1>
            {subtitle && <p className="mt-1 text-sm font-medium text-[#4B5A50]">{subtitle}</p>}
        </header>
    );
}

/** Carga del panel del socio: la forma de la pantalla con brillo, no un spinner en blanco. */
export function PanelLoading({ label }: { label: string }) {
    return (
        <div className="mx-auto max-w-3xl space-y-3 p-4 md:space-y-4 md:p-8" role="status">
            <span className="sr-only">{label}</span>
            <div aria-hidden="true" className="skeleton h-60 rounded-[28px]" />
            <div aria-hidden="true" className="skeleton h-44 rounded-[26px]" />
            <div aria-hidden="true" className="skeleton h-24 rounded-[26px]" />
        </div>
    );
}

export function PanelError({ message }: { message: string }) {
    return <div className="flex min-h-[60vh] items-center justify-center p-8 text-center font-bold text-[#C2412D]">{message}</div>;
}

/** Hoja inferior en el celular, diálogo centrado en escritorio. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
    const titleId = useId();
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div className="soma-sheet fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                onClick={(event) => event.stopPropagation()}
                className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 shadow-2xl sm:rounded-3xl sm:p-6"
            >
                <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-[#E4E1D6] sm:hidden" aria-hidden="true" />
                <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 id={titleId} className="font-display text-xl font-extrabold text-[#13251A]">{title}</h2>
                    <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100">
                        <X className="h-5 w-5" />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}

/** Fila de un cargo: barra de color del concepto, texto y monto a la derecha. */
/** Texto (tinta o blanco) con más contraste sobre un color de concepto. */
export function textOn(hex: string): string {
    const n = parseInt(hex.slice(1), 16);
    const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return (1.05 / (L + 0.05)) >= ((L + 0.05) / (0.0137 + 0.05)) ? '#FFFFFF' : INK;
}

/** Ficha cuadrada del concepto: «CAP», «INT», «CUO»… sobre su color. */
export function ConceptTag({ color, label }: { color: string; label: string }) {
    const tag = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(0, 3).toUpperCase();
    return (
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-extrabold tracking-wide" style={{ background: color, color: textOn(color) }}>
            {tag}
        </span>
    );
}

export function ChargeRow({ color, tag, title, detail, extra, amount, amountClass = 'text-[#13251A]' }: {
    color: string; tag?: string; title: string; detail?: ReactNode; extra?: ReactNode; amount: string; amountClass?: string;
}) {
    return (
        <li className="flex items-center gap-3 py-3">
            {tag ? <ConceptTag color={color} label={tag} /> : <span className="w-1 self-stretch rounded-full" style={{ background: color }} aria-hidden="true" />}
            <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-bold text-[#13251A]">{title}</p>
                {detail && <p className="text-[13px] text-[#4B5A50]">{detail}</p>}
                {extra}
            </div>
            <p className={`shrink-0 text-right font-display text-base font-extrabold tabular-nums ${amountClass}`}>{amount}</p>
        </li>
    );
}
