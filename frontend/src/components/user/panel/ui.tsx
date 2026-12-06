"use client";

import { useEffect, useId, type ReactNode } from 'react';
import { X } from 'lucide-react';

// Piezas visuales compartidas por las 4 secciones del socio (Inicio, Pagos, Préstamo, Grupo).

export function Card({ children, className = '', tone = 'plain' }: { children: ReactNode; className?: string; tone?: 'plain' | 'danger' | 'good' | 'warn' | 'soft' }) {
    const tones = {
        plain: 'border-slate-200 bg-white',
        danger: 'border-rose-200 bg-gradient-to-b from-rose-50 to-white',
        good: 'border-emerald-200 bg-gradient-to-b from-emerald-50 to-white',
        warn: 'border-amber-200 bg-amber-50',
        soft: 'border-emerald-200 bg-emerald-50',
    };
    return <section className={`rounded-3xl border p-4 shadow-sm sm:p-6 ${tones[tone]} ${className}`}>{children}</section>;
}

export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <p className={`text-xs font-black uppercase tracking-wider text-slate-500 ${className}`}>{children}</p>;
}

/** Encabezado de una sección de pantalla (solo en escritorio aparece grande). */
export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
    return (
        <header className="mb-1">
            <h1 className="text-2xl font-black tracking-tight text-slate-900 md:text-3xl">{title}</h1>
            {subtitle && <p className="mt-1 text-sm font-medium text-slate-500">{subtitle}</p>}
        </header>
    );
}

/** Carga del panel del socio: la forma de la pantalla con brillo, no un spinner en blanco. */
export function PanelLoading({ label }: { label: string }) {
    return (
        <div className="mx-auto max-w-3xl space-y-3 p-4 md:space-y-4 md:p-8" role="status">
            <span className="sr-only">{label}</span>
            <div aria-hidden="true" className="skeleton h-5 w-40 rounded-lg" />
            <div aria-hidden="true" className="skeleton h-44 rounded-3xl" />
            <div aria-hidden="true" className="skeleton h-36 rounded-3xl" />
            <div aria-hidden="true" className="skeleton h-28 rounded-3xl" />
        </div>
    );
}

export function PanelError({ message }: { message: string }) {
    return <div className="flex min-h-[60vh] items-center justify-center p-8 text-center font-bold text-rose-600">{message}</div>;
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
                <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" aria-hidden="true" />
                <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 id={titleId} className="text-lg font-black text-slate-900">{title}</h2>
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
export function ChargeRow({ color, title, detail, extra, amount, amountClass = 'text-slate-900' }: {
    color: string; title: string; detail?: ReactNode; extra?: ReactNode; amount: string; amountClass?: string;
}) {
    return (
        <li className="flex items-start gap-3 px-4 py-3">
            <span className="mt-0.5 w-1 self-stretch rounded-full" style={{ background: color }} aria-hidden="true" />
            <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-900">{title}</p>
                {detail && <p className="text-sm text-slate-500">{detail}</p>}
                {extra}
            </div>
            <p className={`shrink-0 text-right font-mono text-base font-bold tabular-nums ${amountClass}`}>{amount}</p>
        </li>
    );
}
