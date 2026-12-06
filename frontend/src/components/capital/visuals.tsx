'use client';

// Piezas visuales de las pantallas de capital 2027 (docs/ahorro-extra.md), con la paleta de la
// marca: verde bosque y dorado de la vasija de SOMA. Solo dibujan lo que reciben; los cálculos
// viven en lib/capitalBooks.ts.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { BRAND, BUCKET_STYLE, jarLayers, ringSegments, type BucketMoney, type CapitalBucket } from '@/lib/capitalBooks';

export const panelClass = 'rounded-[26px] bg-white shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_20px_-12px_rgba(19,37,26,0.25)]';
export const heroClass = 'relative overflow-hidden rounded-[28px] text-[#F6F5F0]';

/** Textura de puntos dorados para los bloques oscuros. Decorativa. */
export function DotTexture({ color = BRAND.gold, opacity = 0.2 }: { color?: string; opacity?: number }) {
    const id = useId().replace(/:/g, '');
    return (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity }}>
            <defs>
                <pattern id={`dots-${id}`} width="14" height="14" patternUnits="userSpaceOnUse">
                    <circle cx="2" cy="2" r="1.3" fill={color} />
                </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#dots-${id})`} />
        </svg>
    );
}

export function Donut({ parts, size = 176, stroke = 22, label, children }: {
    parts: Array<{ key: string; value: number; color: string }>;
    size?: number;
    stroke?: number;
    label: string;
    children?: ReactNode;
}) {
    const r = (size - stroke) / 2;
    const segments = ringSegments(parts.map(({ key, value }) => ({ key, value })), r, 2);
    return (
        <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(246,245,240,0.1)" strokeWidth={stroke} />
                {segments.map((s, i) => (
                    <circle key={s.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={parts[i].color} strokeWidth={stroke}
                        strokeDasharray={s.dash} strokeDashoffset={s.offset} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
                ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
        </div>
    );
}

/** Anillo de una bolsa: color = en caja (sin la ganancia), dorado = ganado, gris = prestado. */
export function BucketRing({ bucket, money: m, size = 78 }: { bucket: CapitalBucket; money: BucketMoney; size?: number }) {
    const stroke = 10;
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const total = m.free + m.lent;
    // Si ya se retiró parte de lo ganado, en caja solo queda `free`: el dorado nunca pasa de ahí.
    const goldMoney = Math.max(0, Math.min(m.earned, m.free));
    const own = total > 0 ? (Math.max(0, m.free - goldMoney) / total) * c : 0;
    const gold = total > 0 ? (goldMoney / total) * c : 0;
    const style = BUCKET_STYLE[bucket];
    return (
        <svg role="img" aria-label={`${style.label}: ${m.free.toFixed(2)} en caja, ${m.lent.toFixed(2)} prestados, ganó ${m.earned.toFixed(2)}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ECEAE2" strokeWidth={stroke} />
            {own > 0.5 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={style.color} strokeWidth={stroke} strokeLinecap="round"
                strokeDasharray={`${own.toFixed(1)} ${c.toFixed(1)}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={BRAND.gold} strokeWidth={stroke}
                strokeDasharray={`${gold.toFixed(1)} ${c.toFixed(1)}`} strokeDashoffset={(-own).toFixed(1)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </svg>
    );
}

export const JAR_PATH = 'M52 36h56v14c0 6 4 10 10 14c22 14 34 38 34 66c0 40-32 62-72 62s-72-22-72-62c0-28 12-52 34-66c6-4 10-8 10-14z';

/** La vasija de la marca, llena por capas con lo libre de cada bolsa; lo prestado sale "a trabajar". */
export function Jar({ buckets, width = 150 }: { buckets: Record<CapitalBucket, BucketMoney>; width?: number }) {
    const id = useId().replace(/:/g, '');
    const bottom = 192;
    const capacity = 150;
    const { layers, total } = jarLayers(buckets, capacity);
    const free = layers.reduce((s, l) => s + l.height, 0);
    const lentShare = total > 0 ? 1 - free / capacity : 0;
    const colors: Record<CapitalBucket, string> = { fee: '#3FA46A', agasajo: '#B28DD0', extra: BUCKET_STYLE.extra.color };
    return (
        <svg role="img" aria-label="Vasija con tu dinero: el color es lo que está en caja; las monedas, lo que salió a trabajar" width={width} height={width * 1.25} viewBox="0 0 160 200" className="shrink-0">
            <defs><clipPath id={`jar-${id}`}><path d={JAR_PATH} /></clipPath></defs>
            <g clipPath={`url(#jar-${id})`}>
                <rect x="0" y="36" width="160" height="160" fill="#16402A" />
                {layers.map((l) => l.height > 0 && (
                    <rect key={l.bucket} x="0" y={bottom - l.fromBottom - l.height} width="160" height={l.height + 0.5} fill={colors[l.bucket]} />
                ))}
            </g>
            <path d={JAR_PATH} fill="none" stroke="#F6F5F0" strokeWidth="3" />
            <rect x="46" y="28" width="68" height="10" rx="5" fill="#F6F5F0" />
            {lentShare > 0.02 && (
                <g>
                    <path d="M70 26 C 78 10, 96 4, 110 6" fill="none" stroke={BRAND.gold} strokeWidth="2" strokeDasharray="3 4" />
                    <g fill={BRAND.gold} stroke={BRAND.deep} strokeWidth="1.5">
                        <circle cx="92" cy="14" r="9" />
                        <circle cx="118" cy="22" r="7" />
                        <circle cx="138" cy="8" r="5.5" />
                    </g>
                </g>
            )}
        </svg>
    );
}

/** Hoja/diálogo con el patrón del panel (bottom sheet en el celular vía `soma-sheet`). */
export function CapitalDialog({ title, subtitle, onClose, busy, children, footer }: {
    title: string;
    subtitle?: string;
    onClose: () => void;
    busy?: boolean;
    children: ReactNode;
    footer?: ReactNode;
}) {
    const titleId = useId();
    const dialog = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        dialog.current?.focus();
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('keydown', onKey); previous?.focus(); };
    }, [busy, onClose]);
    return (
        <div className="soma-sheet fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6">
            <button type="button" aria-label="Cerrar" disabled={busy} onClick={onClose} className="absolute inset-0 bg-[#10301B]/60 backdrop-blur-sm" />
            <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
                className="relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-[28px] bg-[#F6F5F0] text-[#13251A] shadow-2xl outline-none">
                <div className="flex items-start gap-3 px-5 pb-3 pt-5 sm:px-6">
                    <div className="min-w-0 flex-1">
                        <h2 id={titleId} className="font-display text-2xl font-extrabold tracking-tight">{title}</h2>
                        {subtitle && <p className="mt-1 text-sm text-[#4B5A50]">{subtitle}</p>}
                    </div>
                    <button type="button" aria-label="Cerrar" disabled={busy} onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-[#13251A] hover:bg-[#EFEDE6] disabled:opacity-50"><X className="h-5 w-5" /></button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 sm:px-6">{children}</div>
                {footer && <div className="flex gap-3 border-t border-[#E4E1D6] bg-white px-5 py-4 sm:px-6">{footer}</div>}
            </div>
        </div>
    );
}

export const fieldClass = 'min-h-12 w-full rounded-2xl border-2 border-[#E4E1D6] bg-white px-4 text-base text-[#13251A] outline-none focus:border-[#1E4D2B]';
export const labelClass = 'flex flex-col gap-1.5 text-sm font-bold text-[#13251A]';
export const primaryButton = 'min-h-12 flex-1 rounded-2xl bg-[#1E4D2B] px-5 text-[15px] font-extrabold text-[#F6F5F0] hover:bg-[#10301B] disabled:opacity-50';
export const secondaryButton = 'min-h-12 rounded-2xl bg-[#EFEDE6] px-5 text-[15px] font-bold text-[#13251A] hover:bg-[#E4E1D6] disabled:opacity-50';
