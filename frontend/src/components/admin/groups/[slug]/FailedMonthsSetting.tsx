'use client';

import { useEffect, useState } from 'react';
import { Info, Minus, Plus, CalendarX2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import ModuleCard from '@/components/admin/ModuleCard';
import { SettingDialog } from './config/brand';

const MAX = 12;
const RULES = [
    { glyph: '1', title: 'Un mes, un fallo', text: 'Si en un mes se atrasa la cuota, el préstamo o los dos, ese mes cuenta una sola vez.', bg: '#D3E8DA', fg: '#174A2D' },
    { glyph: '⏱', title: 'Atraso = después del vencimiento', text: 'Pagar aunque sea un día tarde (con multa) o seguir debiendo cuenta como mes con atraso.', bg: '#F5ECD3', fg: '#7A5B12' },
    { glyph: 'Σ', title: 'Se suman en todo el año', text: 'No hace falta que sean seguidos. Cada atraso le llega al socio por WhatsApp con cuántos lleva.', bg: '#D6E1F2', fg: '#1B3B6E' },
    { glyph: '!', title: 'Tú decides la suspensión', text: 'Al llegar al límite, el socio queda "para suspender" en la pestaña Suspensión y te avisamos. SOMA no suspende solo.', bg: '#F6DCD5', fg: '#7A2A18' },
];

/** Fila de meses: los permitidos en verde claro y el del límite marcado como revisión. */
function LimitRow({ limit }: { limit: number }) {
    if (limit === 0) return <p className="text-sm text-[#D9E5DC]">Sin control de meses con atraso.</p>;
    return (
        <div className="flex flex-wrap items-center gap-1.5" aria-hidden="true">
            {Array.from({ length: limit }, (_, i) => {
                const last = i === limit - 1;
                return (
                    <span key={i} className={`flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-extrabold ${last ? 'bg-[#C9A24A] text-[#1E2A12]' : 'bg-white/15 text-[#F6F5F0]'}`}>
                        {last ? '⚑' : i + 1}
                    </span>
                );
            })}
        </div>
    );
}

/**
 * "Meses con atraso" en Ajustes del grupo (docs/meses-fallados.md): cuántos meses fallados en el
 * ciclo dejan a un socio "para suspender". 0 apaga el control. Los grupos 2027+ nacen con 3.
 */
export default function FailedMonthsSetting({ groupId, limit, onChanged }: {
    groupId: string;
    limit: number;
    onChanged: () => void;
}) {
    const [value, setValue] = useState(limit);
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);
    useEffect(() => setValue(limit), [limit]);
    const dirty = value !== limit;

    async function save() {
        if (!dirty || busy) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/charges/group/${encodeURIComponent(groupId)}/failed-months/limit`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ limit: value }),
            });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo guardar'));
            toast.success(value === 0 ? 'Control de meses con atraso apagado' : `Límite guardado: ${value} ${value === 1 ? 'mes' : 'meses'}`);
            onChanged();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar');
        } finally {
            setBusy(false);
        }
    }

    const stepClass = 'flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-[#F6F5F0] transition hover:bg-white/25 disabled:opacity-40';
    const content = (
        <section aria-labelledby="failed-months-title" className="flex w-full flex-col gap-3 text-[#13251A]">
            <div className={`${heroClass} bg-[#1E4D2B] p-5`}>
                <DotTexture opacity={0.16} />
                <div className="relative flex flex-col gap-4">
                    <div>
                        <h2 id="failed-months-title" className="font-display text-xl font-extrabold text-[#F6F5F0]">Meses con atraso</h2>
                        <p className="text-sm text-[#D9E5DC]">
                            {value === 0 ? 'Control apagado' : `Al ${value === 1 ? 'primer' : `${value}.º`} mes con atraso en el año, el socio queda para suspender`}
                        </p>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <LimitRow limit={value} />
                        <div className="flex shrink-0 items-center gap-2">
                            <button type="button" aria-label="Un mes menos" className={stepClass} disabled={busy || value <= 0} onClick={() => setValue((v) => Math.max(0, v - 1))}><Minus size={18} /></button>
                            <output aria-live="polite" aria-label="Meses permitidos" className="w-8 text-center font-display text-2xl font-extrabold text-[#F6F5F0]">{value}</output>
                            <button type="button" aria-label="Un mes más" className={stepClass} disabled={busy || value >= MAX} onClick={() => setValue((v) => Math.min(MAX, v + 1))}><Plus size={18} /></button>
                        </div>
                    </div>
                    {dirty && (
                        <div className="flex gap-2">
                            <button type="button" onClick={save} disabled={busy} className="min-h-11 flex-1 rounded-xl bg-[#C9A24A] px-4 text-sm font-extrabold text-[#1E2A12] transition hover:bg-[#D6B25C] disabled:opacity-60">
                                {busy ? 'Guardando…' : 'Guardar'}
                            </button>
                            <button type="button" onClick={() => setValue(limit)} disabled={busy} className="min-h-11 rounded-xl bg-white/10 px-4 text-sm font-bold text-[#F6F5F0] hover:bg-white/15">Cancelar</button>
                        </div>
                    )}
                </div>
            </div>

            <div className={`${panelClass} flex flex-col gap-3 p-4`}>
                <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">Cómo se cuenta</p>
                {RULES.map((e) => (
                    <div key={e.title} className="flex items-start gap-3">
                        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-xl font-display text-base font-extrabold" style={{ background: e.bg, color: e.fg }}>{e.glyph}</span>
                        <span className="flex flex-col gap-0.5">
                            <span className="text-sm font-bold">{e.title}</span>
                            <span className="text-[13px] leading-snug text-[#4B5A50]">{e.text}</span>
                        </span>
                    </div>
                ))}
            </div>

            <p className="flex gap-2.5 rounded-2xl bg-[#EEF4EF] p-3.5 text-[13px] leading-relaxed text-[#1E4D2B]">
                <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Cuentan la cuota mensual y las cuotas de préstamo; no la gestión, el agasajo ni las actividades. Cambiar el límite no borra nada: los atrasos se recalculan con las fechas de pago.</span>
            </p>
        </section>
    );
    return (
        <>
            <ModuleCard title="Meses con atraso" icon={CalendarX2} enabled={limit > 0}
                description="Cuántos meses atrasados en el año dejan a un socio para suspender."
                statusLabel={limit > 0 ? `Límite: ${limit} ${limit === 1 ? 'mes' : 'meses'}` : 'Apagado'}
                onClick={() => setOpen(true)} />
            {open && <SettingDialog label="Avisos y atrasos" onClose={() => setOpen(false)}>{content}</SettingDialog>}
        </>
    );
}
