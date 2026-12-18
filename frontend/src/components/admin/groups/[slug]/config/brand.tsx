'use client';

// Piezas de la pestaña Configuración con la estética de marca (verde bosque, dorado y
// Bricolage), las mismas de "Bolsas de capital" y "Meses con atraso": un bloque oscuro con el
// estado de cada ajuste, un panel blanco con el detalle y una nota al pie.
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Info, Lock, X } from 'lucide-react';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import { ConfigReadOnly } from '@/components/admin/ReadOnly';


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

/**
 * Ventana de un ajuste: se abre desde su tarjeta en Configuración y muestra el bloque oscuro,
 * los paneles y las notas del ajuste. En el celular sube como hoja desde abajo (soma-sheet).
 * Se renderiza en <body> para que ningún contenedor con transform la recorte.
 */
// Ventanas abiertas, la última arriba: Escape cierra solo la de arriba (hay ventanas que abren
// otra encima, como Responsables con «Elegir aval»).
const openDialogs: object[] = [];

/**
 * `interactive`: el diálogo solo muestra información (historiales) y sigue usable para el
 * administrador de un grupo; los demás quedan en solo lectura para él (`ConfigReadOnly`).
 */
export function SettingDialog({ label, onClose, children, wide = false, interactive = false }: { label: string; onClose: () => void; children: ReactNode; wide?: boolean; interactive?: boolean }) {
    const panel = useRef<HTMLDivElement>(null);
    const close = useRef(onClose);
    useEffect(() => { close.current = onClose; }, [onClose]);
    useEffect(() => {
        const token = {};
        openDialogs.push(token);
        const previousFocus = document.activeElement as HTMLElement | null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        panel.current?.focus();
        const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && openDialogs[openDialogs.length - 1] === token) close.current(); };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            openDialogs.splice(openDialogs.indexOf(token), 1);
            document.body.style.overflow = previousOverflow;
            document.removeEventListener('keydown', onKeyDown);
            previousFocus?.focus();
        };
    }, []);
    return createPortal(
        <div className="soma-sheet fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={label}>
            <div className="absolute inset-0 bg-[#13251A]/55 backdrop-blur-sm" onClick={onClose} />
            <div ref={panel} tabIndex={-1} className={`relative flex max-h-[calc(100dvh-1.5rem)] w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} flex-col overflow-hidden rounded-[30px] bg-[#F6F7F4] shadow-2xl outline-none sm:max-h-[calc(100dvh-3rem)]`}>
                <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-1 pt-4">
                    <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">{label}</p>
                    <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded-full text-[#4B5A50] hover:bg-[#E7ECE8]">
                        <X size={20} />
                    </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 sm:px-5">{interactive ? children : <ConfigReadOnly>{children}</ConfigReadOnly>}</div>
            </div>
        </div>,
        document.body,
    );
}
