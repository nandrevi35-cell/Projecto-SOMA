'use client';

import { useState } from 'react';
import { Info, Lock, PieChart } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { BUCKET_STYLE } from '@/lib/capitalBooks';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import ModuleCard from '@/components/admin/ModuleCard';
import { SettingDialog } from './config/brand';

const ON_EFFECTS = [
    { glyph: '3', title: 'Tres bolsas por socio', text: 'Cuota, agasajo y ahorro extra, cada una con lo que está en caja, lo prestado y lo ganado.', bg: '#D3E8DA', fg: '#174A2D' },
    { glyph: '→', title: 'Cada préstamo y actividad se financia', text: 'Con el dinero libre de las bolsas; el interés vuelve a quien lo puso.', bg: '#F5ECD3', fg: '#7A5B12' },
    { glyph: '+', title: 'Ahorro extra', text: 'Depósitos (también por WhatsApp), retiros y la tarjeta "Mi capital trabajando" del socio.', bg: '#D6E1F2', fg: '#1B3B6E' },
    { glyph: '$', title: 'Cierre con bolsas y premios', text: 'El extra se entrega completo; puedes separar un % del interés para premiar.', bg: '#E8DDF2', fg: '#4A2C6B' },
];
const OFF_EFFECTS = [
    { glyph: '=', title: 'Como los grupos 2026', text: 'El interés se reparte según lo que ahorró cada uno, con las normas de siempre.', bg: '#EFEDE6', fg: '#3F433D' },
    { glyph: '×', title: 'Sin ahorro extra ni premios', text: 'No aparecen la pestaña Capital ni la tarjeta del socio.', bg: '#EFEDE6', fg: '#3F433D' },
];
const longDate = (iso: string) => new Date(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Guayaquil' });

/**
 * "Bolsas de capital" en Ajustes del grupo (docs/ahorro-extra.md §9): se activa o apaga hasta el
 * primer préstamo, actividad o depósito de ahorro extra; después queda fija todo el año.
 */
export default function CapitalBooksSetting({ groupSlug, enabled, lockedSince, onChanged }: {
    groupSlug: string;
    enabled: boolean;
    lockedSince: string | null | undefined;
    onChanged: () => void;
}) {
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);
    const locked = Boolean(lockedSince);
    const effects = enabled ? ON_EFFECTS : OFF_EFFECTS;

    async function toggle() {
        if (locked || busy) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupSlug)}/capital-books`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: !enabled }),
            });
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo cambiar'));
            toast.success(!enabled ? 'Bolsas de capital activadas' : 'Bolsas de capital desactivadas');
            onChanged();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo cambiar');
        } finally {
            setBusy(false);
        }
    }

    const content = (
        <section aria-labelledby="capital-books-title" className="flex w-full flex-col gap-3 text-[#13251A]">
            <div className={`${heroClass} bg-[#1E4D2B] p-5`}>
                <DotTexture opacity={0.16} />
                <div className="relative flex items-center gap-4">
                    <svg aria-hidden="true" width="54" height="54" viewBox="0 0 54 54" className="shrink-0">
                        <circle cx="27" cy="27" r="21" fill="none" stroke="rgba(246,245,240,0.18)" strokeWidth="9" />
                        <circle cx="27" cy="27" r="21" fill="none" stroke={BUCKET_STYLE.fee.color} strokeWidth="9" strokeDasharray="49 132" transform="rotate(-90 27 27)" />
                        <circle cx="27" cy="27" r="21" fill="none" stroke={BUCKET_STYLE.agasajo.color} strokeWidth="9" strokeDasharray="40 132" strokeDashoffset="-49" transform="rotate(-90 27 27)" />
                        <circle cx="27" cy="27" r="21" fill="none" stroke={BUCKET_STYLE.extra.color} strokeWidth="9" strokeDasharray="33 132" strokeDashoffset="-89" transform="rotate(-90 27 27)" />
                    </svg>
                    <div className="min-w-0 flex-1">
                        <h2 id="capital-books-title" className="font-display text-xl font-extrabold">Bolsas de capital</h2>
                        <p className="text-sm text-[#D9E5DC]">{enabled ? (locked ? 'Activadas · fijas este año' : 'Activadas') : (locked ? 'Desactivadas · fijas este año' : 'Desactivadas')}</p>
                    </div>
                    <button type="button" role="switch" aria-checked={enabled} aria-labelledby="capital-books-title" disabled={locked || busy} onClick={toggle}
                        className={`flex h-9 w-[60px] shrink-0 items-center rounded-full p-1 transition-colors disabled:opacity-55 ${enabled ? 'justify-end bg-[#C9A24A]' : 'justify-start bg-white/25'}`}>
                        <span className="block size-7 rounded-full bg-[#F6F5F0]" />
                    </button>
                </div>
            </div>

            <div className={`${panelClass} flex flex-col gap-3 p-4`}>
                <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">{enabled ? 'Con las bolsas activadas' : 'Con las bolsas desactivadas'}</p>
                {effects.map((e) => (
                    <div key={e.title} className="flex items-start gap-3">
                        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-xl font-display text-base font-extrabold" style={{ background: e.bg, color: e.fg }}>{e.glyph}</span>
                        <span className="flex flex-col gap-0.5">
                            <span className="text-sm font-bold">{e.title}</span>
                            <span className="text-[13px] leading-snug text-[#4B5A50]">{e.text}</span>
                        </span>
                    </div>
                ))}
            </div>

            {locked ? (
                <p className="flex gap-2.5 rounded-2xl bg-[#F5ECD3] p-3.5 text-[13px] leading-relaxed text-[#5B430C]">
                    <Lock size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>Quedó fija el <b>{longDate(lockedSince!)}</b>, con el primer préstamo, actividad o depósito de ahorro extra. Cambiarla a mitad de año rompería el registro de quién financió cada préstamo. Se vuelve a elegir al crear el grupo del próximo año.</span>
                </p>
            ) : (
                <p className="flex gap-2.5 rounded-2xl bg-[#EEF4EF] p-3.5 text-[13px] leading-relaxed text-[#1E4D2B]">
                    <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>Puedes cambiarla hasta el primer préstamo, actividad o depósito de ahorro extra. Después queda fija todo el año.</span>
                </p>
            )}
        </section>
    );
    return (
        <>
            <ModuleCard title="Bolsas de capital" icon={PieChart} enabled={enabled}
                description="Cuota, agasajo y ahorro extra financian los préstamos; el interés vuelve a quien lo puso."
                statusLabel={`${enabled ? 'Activadas' : 'Desactivadas'}${locked ? ' · fijas' : ''}`}
                actionLabel={locked ? 'Ver detalle' : 'Configurar'} onClick={() => setOpen(true)} />
            {open && <SettingDialog label="Capital del año" onClose={() => setOpen(false)}>{content}</SettingDialog>}
        </>
    );
}
