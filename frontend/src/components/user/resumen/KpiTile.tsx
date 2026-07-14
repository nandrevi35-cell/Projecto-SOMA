import { LucideIcon } from 'lucide-react';

interface KpiTileProps {
    label: string;
    value: string;
    icon: LucideIcon;
    tone: 'emerald' | 'amber' | 'blue' | 'slate' | 'rose';
    hint?: string;
    hintTone?: 'default' | 'danger' | 'good';
}

const TONES: Record<string, { bg: string; fg: string; ring: string }> = {
    emerald: { bg: 'bg-emerald-50', fg: 'text-emerald-600', ring: 'text-emerald-100' },
    amber: { bg: 'bg-amber-50', fg: 'text-amber-600', ring: 'text-amber-100' },
    blue: { bg: 'bg-blue-50', fg: 'text-blue-600', ring: 'text-blue-100' },
    slate: { bg: 'bg-slate-100', fg: 'text-slate-600', ring: 'text-slate-100' },
    rose: { bg: 'bg-rose-50', fg: 'text-rose-600', ring: 'text-rose-100' },
};

export default function KpiTile({ label, value, icon: Icon, tone, hint, hintTone = 'default' }: KpiTileProps) {
    const t = TONES[tone];
    const hintColor = hintTone === 'danger' ? 'text-rose-600' : hintTone === 'good' ? 'text-emerald-600' : 'text-slate-400';
    return (
        <div className="bg-white p-5 md:p-6 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden">
            <div className={`absolute right-0 top-0 w-24 h-24 ${t.bg} rounded-full -mr-8 -mt-8 opacity-60`} />
            <div className="relative z-10 flex items-start gap-4">
                <div className={`w-11 h-11 rounded-2xl ${t.bg} ${t.fg} flex items-center justify-center shrink-0`}>
                    <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                    <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">{label}</p>
                    <p className="text-2xl md:text-3xl font-black text-slate-900 mt-1 tabular-nums">{value}</p>
                    {hint && <p className={`text-xs font-bold mt-1 ${hintColor}`}>{hint}</p>}
                </div>
            </div>
        </div>
    );
}
