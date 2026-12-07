'use client';

import { useCallback, useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import WhatsAppMessagePreview from '@/components/ui/WhatsAppMessagePreview';
import ModuleCard from '@/components/admin/ModuleCard';
import { EffectRow, GoldSwitch, SettingDialog, SettingHero, SettingNote, SettingPanel } from './config/brand';

interface GroupChatStatus {
    enabled: boolean;
    test: boolean;
    since: string | null;
    linked: boolean;
    adminPhoneConfigured: boolean;
    payDay: number;
    nextMonthStart: string | null;
    nextSummary: string | null;
    sentToGroup: number;
    previews: { monthStart: string; summary: string; loans: string; activity: string };
}

type PreviewKey = keyof GroupChatStatus['previews'];
const PREVIEWS: Array<{ key: PreviewKey; label: string }> = [
    { key: 'monthStart', label: 'Inicio de mes' },
    { key: 'summary', label: 'Resumen' },
    { key: 'loans', label: 'Préstamo' },
    { key: 'activity', label: 'Actividad' },
];

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const day = (ymd: string | null) => ymd ? `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}` : '—';

/**
 * «Mensajes al grupo» en Configuración (docs/mensajes-al-grupo.md): SOMA escribe en el chat del
 * grupo de WhatsApp el saludo de inicio de mes, el resumen del día siguiente al vencimiento y
 * los préstamos y actividades nuevos. En prueba, cada mensaje le llega al administrador.
 */
export default function GroupChatMessagesSetting({ groupId }: { groupId: string }) {
    const [status, setStatus] = useState<GroupChatStatus | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);
    const [preview, setPreview] = useState<PreviewKey>('summary');
    const url = `/api/admin/groups/${encodeURIComponent(groupId)}/group-chat-messages`;

    const load = useCallback(async () => {
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            setStatus(await res.json() as GroupChatStatus);
            setFailed(false);
        } catch { setFailed(true); }
    }, [url]);
    useEffect(() => { void load(); }, [load]);

    async function save(next: { enabled: boolean; test: boolean }, done: string) {
        if (busy) return;
        setBusy(true);
        try {
            const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo guardar'));
            toast.success(done);
            await load();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar');
        } finally { setBusy(false); }
    }

    const label = failed ? 'Sin datos' : !status ? 'Consultando…'
        : !status.enabled ? 'Apagado' : status.test ? 'En prueba' : 'Al grupo';
    const heroStatus = !status ? 'Consultando…'
        : !status.enabled ? 'Apagado: SOMA no escribe en el grupo'
        : status.test ? 'En prueba: cada mensaje te llega a ti (canal de administración o privado)'
        : `Encendido · ${status.sentToGroup} ${status.sentToGroup === 1 ? 'mensaje enviado' : 'mensajes enviados'} al grupo`;

    return <>
        <ModuleCard title="Mensajes al grupo" icon={Megaphone} enabled={!!status?.enabled}
            description="Saludo de inicio de mes, resumen de la caja y préstamos nuevos en el grupo de WhatsApp."
            statusLabel={label} onClick={() => setOpen(true)} />
        {open && <SettingDialog label="Mensajes al grupo" onClose={() => setOpen(false)}>
            <section aria-labelledby="group-chat-title" className="flex w-full flex-col gap-3 text-[#13251A]">
                <SettingHero id="group-chat-title" icon={<Megaphone size={24} />} title="Mensajes al grupo" active={!!status?.enabled}
                    status={heroStatus}
                    action={status && <GoldSwitch checked={status.enabled} disabled={busy} labelledBy="group-chat-title"
                        onClick={() => void save({ enabled: !status.enabled, test: status.test }, status.enabled ? 'Mensajes al grupo apagados' : 'Mensajes al grupo encendidos')} />} />

                {status && <SettingPanel label="A dónde van">
                    <div role="radiogroup" aria-label="A dónde van los mensajes" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {[
                            { test: true, title: 'Prueba', text: 'Te llegan a ti, al canal de administración o por privado, marcados como prueba.' },
                            { test: false, title: 'Al grupo de WhatsApp', text: status.linked ? 'Los ven todos los socios en el chat del grupo.' : 'Primero vincula el grupo de WhatsApp.' },
                        ].map((option) => {
                            const selected = status.test === option.test;
                            const disabled = busy || (!option.test && !status.linked);
                            return (
                                <button key={option.title} type="button" role="radio" aria-checked={selected} disabled={disabled}
                                    onClick={() => !selected && void save({ enabled: status.enabled, test: option.test }, option.test ? 'Ahora te llegan a ti, en prueba' : 'Ahora salen al grupo de WhatsApp')}
                                    className={`press flex min-h-11 flex-col items-start gap-0.5 rounded-2xl border-2 p-3 text-left transition disabled:opacity-50 ${selected ? 'border-[#1E4D2B] bg-[#EEF4EF]' : 'border-[#E3E8E4] bg-white hover:border-[#C9D6CC]'}`}>
                                    <span className="text-sm font-extrabold">{option.title}</span>
                                    <span className="text-[13px] leading-snug text-[#4B5A50]">{option.text}</span>
                                </button>
                            );
                        })}
                    </div>
                </SettingPanel>}

                {status && <SettingPanel label="Qué escribe y cuándo">
                    <EffectRow glyph="1" title={`Inicio de mes · próximo: ${day(status.nextMonthStart)}`}
                        text="Un saludo para empezar el mes, después de que cada socio recibió por privado lo que le toca pagar. En enero, la bienvenida al ciclo." />
                    <EffectRow glyph={String(Math.min(status.payDay + 1, 31))} title={`Resumen de la caja · próximo: ${day(status.nextSummary)}`}
                        text="El día siguiente al vencimiento: lo recaudado (sin gestión), los préstamos entregados, el dinero disponible y quién no pagó a tiempo ese mes, con sus meses con atraso."
                        bg="#F5ECD3" fg="#7A5B12" />
                    <EffectRow glyph="$" title="Préstamos y actividades nuevos"
                        text="Cada préstamo entregado (nombre y monto) y cada actividad financiada con dinero de la caja, con lo que queda disponible. Salen entre las 8:00 y las 20:00."
                        bg="#D6E1F2" fg="#1B3B6E" />
                </SettingPanel>}

                {status && <SettingPanel label="Así se verá, con los datos de hoy">
                    <div role="tablist" aria-label="Mensaje" className="flex flex-wrap gap-2">
                        {PREVIEWS.map((p) => (
                            <button key={p.key} type="button" role="tab" aria-selected={preview === p.key} onClick={() => setPreview(p.key)}
                                className={`press min-h-11 rounded-full px-4 text-sm font-bold transition ${preview === p.key ? 'bg-[#1E4D2B] text-[#F6F5F0]' : 'bg-[#EEF4EF] text-[#1E4D2B] hover:bg-[#E2ECE4]'}`}>
                                {p.label}
                            </button>
                        ))}
                    </div>
                    <WhatsAppMessagePreview message={status.previews[preview]} className="rounded-2xl bg-[#E7F3E4] p-4 text-sm leading-relaxed text-[#13251A]" />
                </SettingPanel>}

                {status && !status.linked && <SettingNote tone="lock">
                    Este grupo de ahorro no tiene un grupo de WhatsApp vinculado: solo se puede usar en prueba. Se vincula en la tarjeta «Grupo de WhatsApp».
                </SettingNote>}
                {status && status.test && !status.adminPhoneConfigured && <SettingNote tone="lock">
                    No hay canal de administración ni teléfono del administrador configurado: en prueba no llegará nada.
                </SettingNote>}
                {status?.enabled && <SettingNote>
                    Los préstamos y actividades se avisan desde que se encendió o se pasó de prueba al grupo; nunca se anuncian de golpe los de antes.
                </SettingNote>}
                {failed && <SettingNote tone="lock">No se pudo consultar. Recarga la página.</SettingNote>}
            </section>
        </SettingDialog>}
    </>;
}
