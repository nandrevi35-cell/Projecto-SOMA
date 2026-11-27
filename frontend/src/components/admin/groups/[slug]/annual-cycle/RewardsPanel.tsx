"use client";

import { useMemo, useState } from 'react';
import { Info, Trophy } from 'lucide-react';
import { manualCheck, money, REWARD_MODE_HINT, REWARD_MODE_LABEL, rewardsPayload, type CloseoutCapital, type RewardMode } from '@/lib/closeoutCapital';
import { DotTexture, heroClass, panelClass, primaryButton } from '@/components/capital/visuals';

const MODES: RewardMode[] = ['proportional', 'equal', 'manual_percent', 'manual_amount'];
const TINTS = ['#F5ECD3', '#D3E8DA', '#E8DDF2', '#D6E1F2'];

const initials = (fullName: string) => {
    const first = fullName.split(' - ')[1] ?? fullName;
    return first.trim().slice(0, 2).toUpperCase();
};
const firstName = (fullName: string) => (fullName.split(' - ')[1] ?? fullName).trim().split(' ')[0].toLocaleLowerCase('es');
/** "Apellido - Nombre" (como lo guarda el cierre) → "nombre apellido". */
const displayName = (fullName: string) => {
    const [last, first] = fullName.split(' - ');
    return (first ? `${first} ${last}` : fullName).trim().toLocaleLowerCase('es');
};

/**
 * Paso 2 del cierre 2027+ (docs/ahorro-extra.md §2.9): el sistema propone un ranking y el admin
 * marca a quién premiar y cómo dividir el fondo. Los montos los calcula el servidor al guardar.
 */
export function RewardsPanel({ capital, frozen, saving, onSave, onNext }: {
    capital: CloseoutCapital;
    frozen: boolean;
    saving: boolean;
    onSave: (body: ReturnType<typeof rewardsPayload>) => void;
    onNext: () => void;
}) {
    const saved = capital.rewards;
    // Parte de lo guardado; el padre lo vuelve a montar (key) cuando cambia en el servidor.
    const [mode, setMode] = useState<RewardMode>(saved.mode ?? 'proportional');
    const [winners, setWinners] = useState<string[]>(() => saved.winners.map((w) => w.userId));
    const [manual, setManual] = useState<Record<string, string>>(() => Object.fromEntries(saved.winners.map((w) => [w.userId, String(w.percent ?? w.amount ?? '')])));

    const dirty = mode !== (saved.mode ?? 'proportional')
        || [...winners].sort().join('|') !== saved.winners.map((w) => w.userId).sort().join('|')
        || saved.winners.some((w) => String(w.percent ?? w.amount ?? '') !== (manual[w.userId] ?? ''));
    const check = manualCheck(mode, winners, manual, capital.pool);
    const podium = capital.ranking.slice(0, 3);
    const rest = capital.ranking.slice(3);
    const order = podium.length === 3 ? [podium[1], podium[0], podium[2]] : podium;
    const heights = useMemo(() => ({ 1: 'h-36', 2: 'h-32', 3: 'h-28' } as Record<number, string>), []);

    const toggle = (userId: string) => {
        if (frozen) return;
        setWinners((w) => (w.includes(userId) ? w.filter((id) => id !== userId) : [...w, userId]));
    };

    if (capital.rewardPercent <= 0) {
        return (
            <section className={`${panelClass} flex flex-col gap-3 p-5 text-[#13251A]`}>
                <h3 className="font-display text-xl font-extrabold">Premios</h3>
                <p className="text-sm text-[#4B5A50]">Este grupo no separa un fondo de premios (0 %). Se cambia en las normas del cierre, antes de aprobar.</p>
                <button type="button" onClick={onNext} className={primaryButton}>Seguir: recibos</button>
            </section>
        );
    }

    return (
        <div className="flex flex-col gap-5 text-[#13251A]">
            <section className={`${heroClass} bg-[#1E4D2B] px-4 pt-6 sm:px-6`}>
                <DotTexture opacity={0.16} />
                <div className="relative flex items-center gap-4">
                    <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-[#C9A24A] text-[#10301B]"><Trophy size={30} aria-hidden="true" /></span>
                    <div>
                        <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#C9A24A]">Fondo de premios</p>
                        <p className="font-display text-5xl font-extrabold leading-none">{money(capital.pool)}</p>
                        <p className="mt-1 text-sm text-[#D9E5DC]">{capital.rewardPercent} % de los {money(capital.totalEarned)} ganados en el ciclo</p>
                    </div>
                </div>
                <div className="relative mt-6 grid grid-cols-3 items-end gap-2">
                    {order.map((p) => {
                        const on = winners.includes(p.userId);
                        return (
                            <div key={p.userId} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
                                <span className="flex size-12 items-center justify-center rounded-2xl border-[3px] font-extrabold text-[#13251A]"
                                    style={{ background: TINTS[(p.rank - 1) % 4], borderColor: on ? '#C9A24A' : 'rgba(246,245,240,0.25)' }}>{initials(p.fullName)}</span>
                                <span className="w-full truncate text-sm font-bold capitalize">{firstName(p.fullName)}</span>
                                <span className="text-xs text-[#D9E5DC]">pagó {money(p.interestPaid)}</span>
                                {p.warning && <span className="text-xs font-bold text-[#FFD7DF]">{p.warning.toLocaleLowerCase('es')}</span>}
                                <button type="button" aria-pressed={on} disabled={frozen} onClick={() => toggle(p.userId)}
                                    className={`flex w-full flex-col items-center gap-0.5 rounded-t-2xl pt-3 ${heights[p.rank] ?? 'h-28'} ${on ? 'bg-[#C9A24A] text-[#10301B]' : 'bg-white/[0.12] text-[#F6F5F0]'}`}>
                                    <span className="font-display text-2xl font-extrabold">{p.rank}</span>
                                    <span className="font-display text-base font-extrabold">{on && p.prize > 0 ? money(p.prize) : '—'}</span>
                                    <span className="text-xs font-bold">{on ? 'Premiado' : 'Premiar'}</span>
                                </button>
                            </div>
                        );
                    })}
                </div>
            </section>

            {rest.length > 0 && (
                <ul className="flex flex-col gap-2">
                    {rest.map((p) => {
                        const on = winners.includes(p.userId);
                        return (
                            <li key={p.userId}>
                                <button type="button" aria-pressed={on} disabled={frozen} onClick={() => toggle(p.userId)}
                                    className={`${panelClass} flex min-h-14 w-full items-center gap-3 px-3 text-left ${on ? 'ring-2 ring-[#C9A24A]' : ''}`}>
                                    <span className="w-6 font-display text-lg font-extrabold text-[#4B5A50]">{p.rank}</span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-bold capitalize">{displayName(p.fullName)}</span>
                                        <span className="block text-xs text-[#4B5A50]">
                                            {p.loanCount ? `pagó ${money(p.interestPaid)} · ${p.loanCount} ${p.loanCount === 1 ? 'préstamo' : 'préstamos'}` : 'sin préstamos'}
                                            {p.lateInstallments ? ` · ${p.lateInstallments} cuotas tarde` : ''}
                                            {p.warning ? ` · ${p.warning.toLocaleLowerCase('es')}` : ''}
                                        </span>
                                    </span>
                                    <span className="text-sm font-bold text-[#1E4D2B]">{on ? (p.prize > 0 ? money(p.prize) : 'Premiado') : 'Premiar'}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}

            <section className="flex flex-col gap-3">
                <h3 className="font-display text-xl font-extrabold">¿Cómo lo divides?</h3>
                <div role="radiogroup" aria-label="Modo de reparto" className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#E9E7DE] p-1.5 sm:grid-cols-4">
                    {MODES.map((m) => (
                        <button key={m} type="button" role="radio" aria-checked={mode === m} disabled={frozen} onClick={() => setMode(m)}
                            className={`min-h-12 rounded-xl text-sm ${mode === m ? 'bg-[#1E4D2B] font-extrabold text-[#F6F5F0]' : 'font-semibold'}`}>
                            {REWARD_MODE_LABEL[m]}
                        </button>
                    ))}
                </div>
                <p className="text-sm text-[#4B5A50]">{REWARD_MODE_HINT[mode]}</p>
                {(mode === 'manual_percent' || mode === 'manual_amount') && winners.length > 0 && (
                    <div className={`${panelClass} px-4 py-2`}>
                        {winners.map((id) => {
                            const p = capital.ranking.find((r) => r.userId === id);
                            return (
                                <label key={id} className="flex items-center gap-3 py-1.5 text-sm">
                                    <span className="flex-1 font-bold capitalize">{firstName(p?.fullName ?? 'Socio')}</span>
                                    <input type="number" min={0} step="0.01" inputMode="decimal" disabled={frozen} value={manual[id] ?? ''}
                                        onChange={(e) => setManual((v) => ({ ...v, [id]: e.target.value }))}
                                        aria-label={`${mode === 'manual_percent' ? 'Porcentaje' : 'Monto'} para ${firstName(p?.fullName ?? 'socio')}`}
                                        className="min-h-11 w-28 rounded-xl border-2 border-[#E4E1D6] px-3 text-right text-base font-bold" />
                                    <span className="w-4 text-[#4B5A50]">{mode === 'manual_percent' ? '%' : '$'}</span>
                                </label>
                            );
                        })}
                        <p className={`pb-1 pt-1 text-sm font-bold ${check.ok ? 'text-[#1E4D2B]' : 'text-[#9F1239]'}`}>{check.text}</p>
                    </div>
                )}
                <p className="flex items-start gap-2 rounded-2xl bg-[#F5ECD3] p-3 text-sm text-[#5B430C]">
                    <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                    Todos aportan el {capital.rewardPercent} % de lo que ganó su dinero, extra incluido. El premio se entrega completo, fuera de la regla del umbral.
                </p>
                {saved.error && !dirty && <p role="alert" className="rounded-2xl bg-[#FCE8EC] p-3 text-sm font-semibold text-[#7F1730]">{saved.error}</p>}
            </section>

            {!frozen && (
                <button type="button" className={primaryButton} disabled={saving || !dirty || !winners.length || !check.ok}
                    onClick={() => onSave(rewardsPayload(mode, winners, manual))}>
                    {saving ? 'Guardando…' : dirty ? 'Guardar premios' : 'Premios guardados'}
                </button>
            )}
            <button type="button" onClick={onNext} className="min-h-12 rounded-2xl bg-[#EFEDE6] px-5 text-[15px] font-bold">Seguir: recibos</button>
        </div>
    );
}
