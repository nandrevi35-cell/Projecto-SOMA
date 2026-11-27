// Piezas visuales compartidas por el cierre del ciclo. Paletas validadas con validate_palette.js
// (modo claro): conceptos = colores de CONCEPTS en memberFinance; grupos de reparto = azul/naranja.
import { CONCEPTS } from '@/lib/memberFinance';
import { BRAND, BUCKET_STYLE } from '@/lib/capitalBooks';

export const PART_COLORS = {
    fee: CONCEPTS.fee.color, interest: CONCEPTS.interest.color, agasajo: CONCEPTS.agasajo.color,
    extra: BUCKET_STYLE.extra.color, reward: BRAND.gold, recovery: BRAND.forest,
};
export const GROUP_COLORS = { cumplen: '#2563eb', 'no-cumplen': '#ea580c' } as const;

export const money = (value: number) =>
    `$${value.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface BarPart { key: string; label: string; value: number; color: string }

/** Barra apilada con 2px de separación; cada tramo lleva su valor en el title (hover). */
export function StackedBar({ parts, total, height = 'h-3', label }: { parts: BarPart[]; total: number; height?: string; label: string }) {
    const visible = parts.filter(p => p.value > 0.004);
    return (
        <div role="img" aria-label={`${label}: ${visible.map(p => `${p.label} ${money(p.value)}`).join(', ')}`} className={`flex ${height} w-full gap-[2px] overflow-hidden rounded-full bg-slate-100`}>
            {total > 0 && visible.map(p => (
                <span key={p.key} title={`${p.label}: ${money(p.value)}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} className="h-full first:rounded-l-full last:rounded-r-full" />
            ))}
        </div>
    );
}

export function Legend({ parts }: { parts: BarPart[] }) {
    return (
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-600">
            {parts.map(p => (
                <li key={p.key} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: p.color }} />
                    {p.label} <span className="font-mono font-semibold tabular-nums text-slate-900">{money(p.value)}</span>
                </li>
            ))}
        </ul>
    );
}

export function memberParts(m: { feeRefund: number; interestRefund: number; agasajoRefund: number; extraRefund?: number; rewardAmount?: number; recoveryAmount?: number }): BarPart[] {
    return [
        { key: 'fee', label: 'Cuotas', value: m.feeRefund, color: PART_COLORS.fee },
        { key: 'interest', label: 'Interés', value: m.interestRefund, color: PART_COLORS.interest },
        { key: 'agasajo', label: 'Agasajo', value: m.agasajoRefund, color: PART_COLORS.agasajo },
        { key: 'extra', label: 'Ahorro extra', value: m.extraRefund ?? 0, color: PART_COLORS.extra },
        { key: 'reward', label: 'Premio', value: m.rewardAmount ?? 0, color: PART_COLORS.reward },
        { key: 'recovery', label: 'Cobrado después', value: m.recoveryAmount ?? 0, color: PART_COLORS.recovery },
    ];
}
