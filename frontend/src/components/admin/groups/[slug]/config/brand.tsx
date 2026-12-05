'use client';

// Piezas de la pestaña Configuración con la estética de marca (verde bosque, dorado y
// Bricolage), las mismas de "Bolsas de capital" y "Meses con atraso": un bloque oscuro con el
// estado de cada ajuste, un panel blanco con el detalle y una nota al pie.
import type { ReactNode } from 'react';
import { ChevronDown, Info, Lock } from 'lucide-react';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';


/** Bloque oscuro de un ajuste: ícono, título, estado y una acción a la derecha. */
export function SettingHero({ id, icon, title, status, action, active = true }: {
    id: string;
    icon: ReactNode;
    title: string;
    status: ReactNode;
    action?: ReactNode;
    /** Ícono dorado cuando el ajuste está activo; tenue cuando no. */
    active?: boolean;
}) {
    return (
        <div className={`${heroClass} bg-[#1E4D2B] p-5`}>
            <DotTexture opacity={0.16} />
            <div className="relative flex flex-wrap items-center gap-4">
                <span aria-hidden="true" className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${active ? 'bg-[#C9A24A] text-[#1E2A12]' : 'bg-white/15 text-[#F6F5F0]'}`}>
                    {icon}
                </span>
                <div className="min-w-[9rem] flex-1">
                    <h2 id={id} className="font-display text-xl font-extrabold text-[#F6F5F0]">{title}</h2>
                    <p className="text-sm text-[#D9E5DC]">{status}</p>
                </div>
                {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
            </div>
        </div>
    );
}

/** Interruptor dorado como el de "Bolsas de capital". */
export function GoldSwitch({ checked, onClick, disabled, labelledBy }: { checked: boolean; onClick: () => void; disabled?: boolean; labelledBy: string }) {
    return (
        <button type="button" role="switch" aria-checked={checked} aria-labelledby={labelledBy} disabled={disabled} onClick={onClick}
            className={`flex h-9 w-[60px] shrink-0 items-center rounded-full p-1 transition-colors disabled:opacity-55 ${checked ? 'justify-end bg-[#C9A24A]' : 'justify-start bg-white/25'}`}>
            <span className="block size-7 rounded-full bg-[#F6F5F0]" />
        </button>
    );
}

/** Botón dorado sobre el bloque oscuro. */
export function GoldButton({ children, onClick, disabled, type = 'button' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; type?: 'button' | 'submit' }) {
    return (
        <button type={type} onClick={onClick} disabled={disabled}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C9A24A] px-4 text-sm font-extrabold text-[#1E2A12] transition hover:bg-[#D6B25C] disabled:opacity-60">
            {children}
        </button>
    );
}

/** Panel blanco con un rótulo en versalitas. */
export function SettingPanel({ label, children, className = '' }: { label?: string; children: ReactNode; className?: string }) {
    return (
        <div className={`${panelClass} flex flex-col gap-3 p-4 sm:p-5 ${className}`}>
            {label && <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">{label}</p>}
            {children}
        </div>
    );
}

/** Fila de explicación con glifo de color, como las de "Con las bolsas activadas". */
export function EffectRow({ glyph, title, text, bg = '#D3E8DA', fg = '#174A2D' }: { glyph: ReactNode; title: string; text: ReactNode; bg?: string; fg?: string }) {
    return (
        <div className="flex items-start gap-3">
            <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-xl font-display text-base font-extrabold" style={{ background: bg, color: fg }}>{glyph}</span>
            <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-bold text-[#13251A]">{title}</span>
                <span className="text-[13px] leading-snug text-[#4B5A50]">{text}</span>
            </span>
        </div>
    );
}

/** Nota al pie: informativa (verde) o de bloqueo (dorada). */
export function SettingNote({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'lock' }) {
    const Icon = tone === 'lock' ? Lock : Info;
    return (
        <p className={`flex gap-2.5 rounded-2xl p-3.5 text-[13px] leading-relaxed ${tone === 'lock' ? 'bg-[#F5ECD3] text-[#5B430C]' : 'bg-[#EEF4EF] text-[#1E4D2B]'}`}>
            <Icon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{children}</span>
        </p>
    );
}

/** Panel que se abre y se cierra (historiales). */
export function DisclosurePanel({ title, subtitle, open, onToggle, children }: { title: string; subtitle?: string; open: boolean; onToggle: () => void; children: ReactNode }) {
    return (
        <section className={`${panelClass} overflow-hidden`}>
            <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left sm:px-5">
                <span className="min-w-0 flex-1">
                    <span className="block font-display text-base font-extrabold text-[#13251A]">{title}</span>
                    {subtitle && <span className="block text-[13px] text-[#4B5A50]">{subtitle}</span>}
                </span>
                <ChevronDown aria-hidden="true" className={`h-5 w-5 shrink-0 text-[#1E4D2B] transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && <div className="border-t border-[#E7ECE8] p-4 sm:p-5">{children}</div>}
        </section>
    );
}

/** Rótulo de cada grupo de ajustes en la pestaña. */
export function SectionLabel({ title, text }: { title: string; text?: string }) {
    return (
        <div className="px-1">
            <h2 className="font-display text-lg font-extrabold text-[#13251A]">{title}</h2>
            {text && <p className="text-sm text-[#4B5A50]">{text}</p>}
        </div>
    );
}

/** Campo de formulario con la tipografía del panel. */
export const fieldClass = 'mt-1 block min-h-11 w-full rounded-xl border border-[#D5DED8] bg-white px-3 text-base text-[#13251A] outline-none focus:border-[#1E4D2B] focus:ring-4 focus:ring-[#1E4D2B]/10 sm:text-sm';
export const primaryButtonClass = 'min-h-11 rounded-xl bg-[#1E4D2B] px-5 text-sm font-extrabold text-[#F6F5F0] transition hover:bg-[#163a20] disabled:opacity-50';
