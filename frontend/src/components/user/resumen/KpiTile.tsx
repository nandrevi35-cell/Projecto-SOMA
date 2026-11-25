import { LucideIcon } from 'lucide-react';

export interface KpiBreakdownItem {
    label: string;
    value: string;
    color?: string; // punto de color por concepto
}

interface KpiTileProps {
    label: string;
    value: string;
    icon: LucideIcon;
    tone: 'emerald' | 'amber' | 'blue' | 'slate' | 'rose';
    hint?: string;
    hintTone?: 'default' | 'danger' | 'good';
    breakdown?: KpiBreakdownItem[];
}

const TONES: Record<string, { bg: string; fg: string }> = {
    emerald: { bg: 'bg-emerald-50', fg: 'text-emerald-600' },
    amber: { bg: 'bg-amber-50', fg: 'text-amber-600' },
    blue: { bg: 'bg-blue-50', fg: 'text-blue-600' },
    slate: { bg: 'bg-slate-100', fg: 'text-slate-600' },
    rose: { bg: 'bg-rose-50', fg: 'text-rose-600' },
};

export default function KpiTile({ label, value, icon: Icon, tone, hint, hintTone = 'default', breakdown }: KpiTileProps) {
    const t = TONES[tone];
    const hintColor = hintTone === 'danger' ? 'text-rose-600' : hintTone === 'good' ? 'text-emerald-600' : 'text-slate-400';
    return (
        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden flex flex-col">
            <div className={`absolute right-0 top-0 w-24 h-24 ${t.bg} rounded-full -mr-8 -mt-8 opacity-60`} />
            <div className="relative z-10 flex items-start gap-3">
                <div className={`hidden w-11 h-11 rounded-2xl ${t.bg} ${t.fg} sm:flex items-center justify-center shrink-0`}>
                    <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                    <p className="text-xs font-black uppercase tracking-wide text-slate-500 sm:text-[11px] sm:tracking-widest sm:text-slate-400">{label}</p>
                    <p className="mt-0.5 break-words text-lg font-black tabular-nums text-slate-900 sm:text-2xl md:text-3xl">{value}</p>
                </div>
            </div>

            {breakdown && breakdown.length > 0 && (
                <div className="relative z-10 mt-3 pt-3 border-t border-slate-100 space-y-1.5">
                    {breakdown.map((b) => (
                        <div key={b.label} className="flex items-center gap-2 text-xs">
                            {b.color && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: b.color }} />}
                            <span className="font-semibold text-slate-500 truncate">{b.label}</span>
                            <span className="font-black text-slate-800 tabular-nums ml-auto">{b.value}</span>
                        </div>
                    ))}
                </div>
            )}

            {hint && !breakdown && <p className={`relative z-10 text-xs font-bold mt-2 ${hintColor}`}>{hint}</p>}
        </div>
    );
}
