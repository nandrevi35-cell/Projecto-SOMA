'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Copy, MessageCircle, Send, ShieldCheck, Unlink, User, UsersRound } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { SettingDialog, SettingHero, SettingNote, SettingPanel, primaryButtonClass } from '@/components/admin/groups/[slug]/config/brand';

export interface AdminChannelStatus {
    linked: boolean;
    code: string;
    linkedAt: string | null;
    privateConfigured: boolean;
    lastMessage: { status: string; createdAt: string; subtype: string | null } | null;
}

/** Lo que va a cada lado (docs/canal-de-administracion.md). */
const TO_CHANNEL = [
    'Comprobantes por revisar, duplicados o con error',
    'Solicitudes de préstamo y de retiro de ahorro extra',
    'Socios para suspender y multas del día',
    'Revisión de cuentas y alertas del servidor',
    'Mensajes al grupo en prueba',
];
const TO_PRIVATE = [
    'Tus recordatorios de pago',
    'Bienvenida del ciclo y cumpleaños',
    'Confirmación de tus pagos y tu plan de préstamo',
    'Códigos de acceso',
];

const STATUS_LABEL: Record<string, string> = {
    queued: 'en cola', sent: 'enviado', accepted: 'enviado', delivered: 'entregado', read: 'leído', failed: 'falló', review: 'requiere revisión',
};

const when = (iso: string) => new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}).format(new Date(iso));

function Lane({ icon, title, items, tone }: { icon: ReactNode; title: string; items: string[]; tone: 'gold' | 'forest' }) {
    const head = tone === 'gold' ? 'bg-[#C9A24A] text-[#1E2A12]' : 'bg-[#1E4D2B] text-[#F6F5F0]';
    return (
        <div className="flex min-w-[220px] flex-1 flex-col overflow-hidden rounded-[22px] bg-white shadow-[0_1px_0_rgba(19,37,26,0.06),0_8px_24px_-16px_rgba(19,37,26,0.35)]">
            <div className={`flex items-center gap-2 px-4 py-3 text-sm font-extrabold ${head}`}>{icon}{title}</div>
            <ul className="flex flex-col gap-2 p-4 text-[13px] leading-snug text-[#13251A]">
                {items.map((item) => (
                    <li key={item} className="flex gap-2">
                        <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${tone === 'gold' ? 'bg-[#C9A24A]' : 'bg-[#1E4D2B]'}`} />
                        {item}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * Canal de administración (docs/canal-de-administracion.md): un grupo de WhatsApp donde SOMA
 * avisa todo lo operativo, para que el chat privado del administrador quede solo para lo que
 * le llega como socio. Se vincula escribiendo el código en ese grupo.
 */
export default function AdminChannelDialog({ onClose }: { onClose: () => void }) {
    const [status, setStatus] = useState<AdminChannelStatus | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/admin-channel', { cache: 'no-store' });
            if (!res.ok) throw new Error();
            setStatus(await res.json() as AdminChannelStatus);
            setFailed(false);
        } catch { setFailed(true); }
    }, []);
    useEffect(() => { void load(); }, [load]);

    async function act(url: string, method: 'POST' | 'DELETE', done: string) {
        if (busy) return;
        setBusy(true);
        try {
            const res = await fetch(url, { method });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo completar'));
            toast.success(done);
            await load();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo completar');
        } finally { setBusy(false); }
    }

    async function copyCode() {
        if (!status) return;
        try {
            await navigator.clipboard.writeText(status.code);
            toast.success('Código copiado');
        } catch { toast.error('No se pudo copiar; escríbelo a mano'); }
    }

    const heroStatus = failed ? 'No se pudo consultar' : !status ? 'Consultando…'
        : status.linked ? `Vinculado${status.linkedAt ? ` desde el ${when(status.linkedAt)}` : ''}`
            : status.privateConfigured ? 'Sin vincular: los avisos llegan a tu privado' : 'Sin vincular y sin teléfono del administrador';

    return (
        <SettingDialog label="Canal de administración" onClose={onClose} wide>
            <div className="flex flex-col gap-4">
                <SettingHero id="admin-channel" icon={<ShieldCheck size={22} />} title="Avisos de administración" status={heroStatus} active={!!status?.linked} />

                <div className="flex flex-wrap gap-3">
                    <Lane tone="gold" icon={<UsersRound size={18} aria-hidden="true" />} title={status?.linked ? 'Al canal de administración' : 'Al canal, cuando lo vincules'} items={TO_CHANNEL} />
                    <Lane tone="forest" icon={<User size={18} aria-hidden="true" />} title="Siempre por tu privado" items={TO_PRIVATE} />
                </div>

                {status && !status.linked && <SettingPanel label="Cómo vincularlo">
                    <ol className="flex flex-col gap-3 text-[14px] leading-relaxed text-[#13251A]">
                        <li className="flex gap-3"><Step n={1} />Crea en WhatsApp un grupo, por ejemplo «SOMA · Administración», y agrega el número de SOMA.</li>
                        <li className="flex flex-wrap items-center gap-3"><Step n={2} />Escribe en ese grupo este código:
                            <button type="button" onClick={copyCode} className="press flex min-h-11 items-center gap-2 rounded-xl bg-[#1E4D2B] px-4 font-display text-lg font-extrabold tracking-wider text-[#F6F5F0]" aria-label={`Copiar el código ${status.code}`}>
                                {status.code}<Copy size={16} aria-hidden="true" />
                            </button>
                        </li>
                        <li className="flex gap-3"><Step n={3} />SOMA confirma en el grupo. Desde ese momento los avisos de «Al canal» llegan ahí.</li>
                    </ol>
                </SettingPanel>}

                {status?.linked && <SettingPanel label="Estado">
                    <p className="flex items-center gap-2 text-[14px] text-[#13251A]">
                        <MessageCircle size={18} className="text-[#1E4D2B]" aria-hidden="true" />
                        {status.lastMessage
                            ? <>Último aviso: {when(status.lastMessage.createdAt)} · {STATUS_LABEL[status.lastMessage.status] ?? status.lastMessage.status}</>
                            : 'Todavía no se envió ningún aviso al canal.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busy} onClick={() => act('/api/admin/admin-channel/test', 'POST', 'Prueba en cola: llega en unos segundos')} className={`${primaryButtonClass} press flex items-center gap-2`}>
                            <Send size={16} aria-hidden="true" />Enviar prueba
                        </button>
                        <button type="button" disabled={busy} onClick={() => act('/api/admin/admin-channel', 'DELETE', 'Canal desvinculado: los avisos vuelven a tu privado')} className="press flex min-h-11 items-center gap-2 rounded-xl bg-[#EEF4EF] px-5 text-sm font-extrabold text-[#1E4D2B] hover:bg-[#E2ECE4] disabled:opacity-50">
                            <Unlink size={16} aria-hidden="true" />Desvincular
                        </button>
                    </div>
                </SettingPanel>}

                <SettingNote>
                    En el canal puedes escribir <b>pendientes</b> para ver lo que falta cobrar este mes. Si los avisos al canal dejan de salir, SOMA te avisa por privado.
                </SettingNote>
                {status && !status.privateConfigured && <SettingNote tone="lock">
                    El servidor no tiene el teléfono del administrador: sin canal vinculado, los avisos no llegan a ningún lado.
                </SettingNote>}
                {failed && <SettingNote tone="lock">No se pudo consultar. Recarga la página.</SettingNote>}
            </div>
        </SettingDialog>
    );
}

function Step({ n }: { n: number }) {
    return <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#C9A24A] text-sm font-extrabold text-[#1E2A12]">{n}</span>;
}
