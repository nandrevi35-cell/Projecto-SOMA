'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Info, PartyPopper, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import { DotTexture, heroClass, panelClass } from '@/components/capital/visuals';
import WhatsAppMessagePreview from '@/components/ui/WhatsAppMessagePreview';
import { fileBase64 } from './annual-closeout/closeoutShared';
import ModuleCard from '@/components/admin/ModuleCard';
import { SettingDialog } from './config/brand';

interface WelcomeStatus {
    enabled: boolean;
    cycleYear: number;
    sent: number;
    waiting: number;
    withoutCharges: number;
    preview: string | null;
    document: { fileName: string; size: number; uploadedAt: string } | null;
    documentCaption: string;
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * «Bienvenida por WhatsApp» en Ajustes del grupo (docs/arranque-ciclo-2027.md): encendida, el 1 de
 * enero del ciclo cada socio con cuotas asignadas recibe lo que tiene por pagar, y un socio que
 * entra después la recibe apenas se le asignan sus cuotas. Sale una sola vez por socio.
 */
export default function WelcomeMessageSetting({ groupId }: { groupId: string }) {
    const [status, setStatus] = useState<WelcomeStatus | null>(null);
    const [busy, setBusy] = useState(false);
    const [showPreview, setShowPreview] = useState(false);
    const [open, setOpen] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);
    const load = useCallback(async () => {
        const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/welcome`, { cache: 'no-store' });
        if (res.ok) setStatus(await res.json() as WelcomeStatus);
    }, [groupId]);
    useEffect(() => { void load(); }, [load]);

    async function toggle() {
        if (!status || busy) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/welcome`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: !status.enabled }),
            });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo guardar'));
            toast.success(status.enabled ? 'Bienvenida apagada' : 'Bienvenida encendida');
            await load();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar');
        } finally {
            setBusy(false);
        }
    }

    async function upload(file: File) {
        if (busy) return;
        if (file.type !== 'application/pdf' || file.size > 5 * 1024 * 1024) {
            toast.error('Elige un PDF de hasta 5 MB');
            return;
        }
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/welcome/document`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fileName: file.name, contentBase64: await fileBase64(file) }),
            });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo subir el PDF'));
            toast.success('PDF listo: sale después de la bienvenida');
            await load();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo subir el PDF');
        } finally {
            setBusy(false);
            if (fileInput.current) fileInput.current.value = '';
        }
    }

    async function removeDocument() {
        if (busy) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupId)}/welcome/document`, { method: 'DELETE' });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo quitar'));
            toast.success('PDF quitado');
            await load();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo quitar');
        } finally {
            setBusy(false);
        }
    }

    const year = status?.cycleYear ?? '';
    const stats = status ? [
        { value: status.sent, label: status.sent === 1 ? 'ya la recibió' : 'ya la recibieron' },
        { value: status.waiting, label: status.waiting === 1 ? 'la recibirá' : 'la recibirán' },
        { value: status.withoutCharges, label: 'sin cuotas todavía' },
    ] : [];

    const content = (
        <section aria-labelledby="welcome-title" className="flex w-full flex-col gap-3 text-[#13251A]">
            <div className={`${heroClass} bg-[#1E4D2B] p-5`}>
                <DotTexture opacity={0.16} />
                <div className="relative flex flex-col gap-4">
                    <div className="flex items-center gap-4">
                        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${status?.enabled ? 'bg-[#C9A24A] text-[#1E2A12]' : 'bg-white/15 text-[#F6F5F0]'}`} aria-hidden="true">
                            <PartyPopper size={24} />
                        </span>
                        <div className="min-w-0 flex-1">
                            <h2 id="welcome-title" className="font-display text-xl font-extrabold text-[#F6F5F0]">Bienvenida por WhatsApp</h2>
                            <p className="text-sm text-[#D9E5DC]">
                                {status === null ? 'Consultando…'
                                    : status.enabled ? `Sale el 1 de enero de ${year} a las 8:30 y a cada socio nuevo`
                                        : 'Apagada'}
                            </p>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={!!status?.enabled}
                            aria-label="Bienvenida por WhatsApp"
                            disabled={!status || busy}
                            onClick={toggle}
                            className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-50 ${status?.enabled ? 'bg-[#C9A24A]' : 'bg-white/25'}`}
                        >
                            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${status?.enabled ? 'left-7' : 'left-1'}`} />
                        </button>
                    </div>
                    {status && (
                        <div className="grid grid-cols-3 gap-2">
                            {stats.map((s) => (
                                <div key={s.label} className="rounded-2xl bg-white/10 px-3 py-2.5">
                                    <p className="font-display text-2xl font-extrabold text-[#F6F5F0]">{s.value}</p>
                                    <p className="text-xs leading-tight text-[#D9E5DC]">{s.label}</p>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {status && (
                <div className={`${panelClass} flex flex-col gap-3 p-4`}>
                    <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">PDF que va después de la bienvenida</p>
                    {status.document ? (
                        <div className="flex items-center gap-3">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F6E3DD] text-[#9A3A24]" aria-hidden="true"><FileText size={22} /></span>
                            <div className="min-w-0 flex-1">
                                <a href={`/api/admin/groups/${encodeURIComponent(groupId)}/welcome/document`} target="_blank" rel="noreferrer" className="block truncate text-sm font-bold text-[#1E4D2B] underline-offset-2 hover:underline">
                                    {status.document.fileName}
                                </a>
                                <p className="text-xs text-[#4B5A50]">{kb(status.document.size)}</p>
                            </div>
                            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy} className="min-h-11 rounded-xl px-3 text-sm font-bold text-[#1E4D2B] hover:bg-[#E7F0E9] disabled:opacity-50">Cambiar</button>
                            <button type="button" onClick={removeDocument} disabled={busy} className="min-h-11 rounded-xl px-3 text-sm font-bold text-[#9A3A24] hover:bg-[#F6E3DD] disabled:opacity-50">Quitar</button>
                        </div>
                    ) : (
                        <button type="button" onClick={() => fileInput.current?.click()} disabled={busy}
                            className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-dashed border-[#B9C4BC] text-sm font-bold text-[#1E4D2B] hover:bg-[#E7F0E9] disabled:opacity-50">
                            <Upload size={18} aria-hidden="true" /> Subir el PDF de ficha y reglamento
                        </button>
                    )}
                    <input ref={fileInput} type="file" accept="application/pdf" className="hidden" aria-label="PDF de ficha y reglamento"
                        onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file); }} />
                    <p className="text-[13px] leading-snug text-[#4B5A50]">
                        Cada socio recibe 2 mensajes: la bienvenida y, unos segundos después, este PDF. Salen de a uno por la cola de
                        WhatsApp, separados entre sí, nunca todos a la vez. Ese día no reciben además el recordatorio.
                    </p>
                </div>
            )}

            {status?.preview && (
                <div className={`${panelClass} flex flex-col gap-3 p-4`}>
                    <button type="button" onClick={() => setShowPreview((v) => !v)} className="flex min-h-11 items-center justify-between text-left">
                        <span className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#4B5A50]">Así le llega a un socio</span>
                        <span className="text-sm font-bold text-[#1E4D2B]">{showPreview ? 'Ocultar' : 'Ver mensaje'}</span>
                    </button>
                    {showPreview && (
                        <WhatsAppMessagePreview message={status.preview} className="rounded-2xl bg-[#E7F3E4] p-4 text-sm leading-relaxed text-[#13251A]" />
                    )}
                </div>
            )}

            <p className="flex gap-2.5 rounded-2xl bg-[#EEF4EF] p-3.5 text-[13px] leading-relaxed text-[#1E4D2B]">
                <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                    Lleva lo que vence primero y todo lo del ciclo, con el monto que falta. Llega una sola vez a cada socio,
                    y a quien recibe los avisos de su familia. Quien todavía no tiene cuotas la recibe cuando se las asignes.
                </span>
            </p>
        </section>
    );
    return (
        <>
            <ModuleCard title="Bienvenida por WhatsApp" icon={PartyPopper} enabled={!!status?.enabled}
                description="El 1 de enero cada socio recibe lo que debe y el PDF de ficha y reglamento."
                statusLabel={!status ? 'Consultando…' : status.enabled ? `Encendida${status.document ? ' · con PDF' : ' · falta el PDF'}` : 'Apagada'}
                actionLabel={status?.enabled ? 'Ver detalle' : 'Configurar'} onClick={() => setOpen(true)} />
            {open && <SettingDialog label="Avisos y atrasos" onClose={() => setOpen(false)}>{content}</SettingDialog>}
        </>
    );
}
