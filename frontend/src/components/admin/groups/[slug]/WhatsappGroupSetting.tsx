'use client';

import { useCallback, useEffect, useState } from 'react';
import { Info, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import GroupCodeChip from '@/components/admin/GroupCodeChip';
import ModuleCard from '@/components/admin/ModuleCard';
import { SettingDialog } from './config/brand';

interface ChatStatus { linked: boolean; linkCode: string | null; receipts: number; lastReceiptAt: string | null }

const shortDate = (d: string) => new Date(d).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' });

/**
 * «Grupo de WhatsApp» en Ajustes del grupo (docs/comprobantes-varios-grupos.md): los
 * comprobantes que llegan por el grupo de WhatsApp vinculado se registran en este grupo de
 * ahorro aunque quien los manda esté en otro también. Se vincula enviando el código del grupo
 * dentro del grupo de WhatsApp desde el número de SOMA; mientras no esté vinculado, la tarjeta
 * vuelve a consultar cada pocos segundos para mostrar el cambio sin recargar.
 */
export default function WhatsappGroupSetting({ groupId }: { groupId: string }) {
    const [status, setStatus] = useState<ChatStatus | null>(null);
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);
    const load = useCallback(async () => {
        const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/whatsapp-chat`, { cache: 'no-store' });
        if (res.ok) setStatus(await res.json() as ChatStatus);
    }, [groupId]);
    useEffect(() => { void load(); }, [load]);
    useEffect(() => {
        if (!open || !status || status.linked) return;
        const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000);
        return () => clearInterval(timer);
    }, [open, status, load]);

    async function unlink() {
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/whatsapp-chat`, { method: 'DELETE' });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo desvincular'));
            toast.success('Grupo de WhatsApp desvinculado');
            await load();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo desvincular');
        } finally {
            setBusy(false);
        }
    }

    const code = status?.linkCode || 'el código';
    const steps = [
        { glyph: '1', title: 'Copia el código de este grupo', text: 'Es único: ningún otro grupo tiene el mismo. También está en la tarjeta del grupo, en Grupos.' },
        { glyph: '2', title: 'Envíalo en el grupo de WhatsApp', text: `Desde el WhatsApp de SOMA, dentro del grupo de WhatsApp de este ciclo, envía solo ${code} (sin más texto).` },
        { glyph: '3', title: 'Listo', text: 'Esta tarjeta cambia sola a «Vinculado» y te llega la confirmación por privado. Puedes borrar el mensaje del grupo después.' },
    ];

    const content = (
        <section aria-labelledby="whatsapp-group-title" className="flex w-full flex-col gap-3 text-[#13251A]">
            <div className={`${heroClass} bg-[#1E4D2B] p-5`}>
                <DotTexture opacity={0.16} />
                <div className="relative flex flex-wrap items-center gap-4">
                    <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${status?.linked ? 'bg-[#C9A24A] text-[#1E2A12]' : 'bg-white/15 text-[#F6F5F0]'}`} aria-hidden="true">
                        <MessageCircle size={24} />
                    </span>
                    <div className="min-w-[13rem] flex-1">
                        <h2 id="whatsapp-group-title" className="font-display text-xl font-extrabold text-[#F6F5F0]">Grupo de WhatsApp</h2>
                        <p className="text-sm text-[#D9E5DC]">
                            {status === null ? 'Consultando…'
                                : !status.linked ? 'Sin vincular'
                                : status.receipts > 0 ? `Vinculado · ${status.receipts} comprobante${status.receipts === 1 ? '' : 's'} llegaron por ahí${status.lastReceiptAt ? `, el último el ${shortDate(status.lastReceiptAt)}` : ''}`
                                : 'Vinculado · todavía no llega ningún comprobante por ahí'}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {status?.linkCode && <GroupCodeChip code={status.linkCode} tone="dark" />}
                        {status?.linked && (
                            <button type="button" onClick={unlink} disabled={busy} className="min-h-11 shrink-0 rounded-xl bg-white/10 px-4 text-sm font-bold text-[#F6F5F0] hover:bg-white/15 disabled:opacity-60">
                                {busy ? 'Quitando…' : 'Desvincular'}
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {!status?.linked && (
                <div className={`${panelClass} flex flex-col gap-3 p-4`}>
                    <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">Cómo se vincula</p>
                    {steps.map((step) => (
                        <div key={step.glyph} className="flex items-start gap-3">
                            <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#D3E8DA] font-display text-base font-extrabold text-[#174A2D]">{step.glyph}</span>
                            <span className="flex flex-col gap-0.5">
                                <span className="text-sm font-bold">{step.title}</span>
                                <span className="text-[13px] leading-snug text-[#4B5A50]">{step.text}</span>
                            </span>
                        </div>
                    ))}
                </div>
            )}

            <p className="flex gap-2.5 rounded-2xl bg-[#EEF4EF] p-3.5 text-[13px] leading-relaxed text-[#1E4D2B]">
                <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Si alguien está en dos grupos y su comprobante llega por privado, SOMA busca el año o el nombre del grupo en lo que escribió; si no lo dice, le pregunta a qué grupo va y registra el pago con su respuesta.</span>
            </p>
        </section>
    );
    return (
        <>
            <ModuleCard title="Grupo de WhatsApp" icon={MessageCircle} enabled={!!status?.linked}
                description="Lo que llega por el grupo de WhatsApp vinculado se registra en este grupo."
                statusLabel={!status ? 'Consultando…' : `${status.linked ? 'Vinculado' : 'Sin vincular'}${status.linkCode ? ` · ${status.linkCode}` : ''}`}
                actionLabel={status?.linked ? 'Ver detalle' : 'Vincular'} onClick={() => setOpen(true)} />
            {open && <SettingDialog label="Pagos por WhatsApp" onClose={() => setOpen(false)}>{content}</SettingDialog>}
        </>
    );
}
