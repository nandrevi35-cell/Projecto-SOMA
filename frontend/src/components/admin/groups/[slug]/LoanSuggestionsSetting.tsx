'use client';

import { useCallback, useEffect, useState } from 'react';
import { Sprout } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import WhatsAppMessagePreview from '@/components/ui/WhatsAppMessagePreview';
import ModuleCard from '@/components/admin/ModuleCard';
import { EffectRow, GoldSwitch, SettingDialog, SettingHero, SettingNote, SettingPanel } from './config/brand';

interface LoanSuggestionsStatus {
    enabled: boolean;
    test: boolean;
    since: string | null;
    capitalBooks: boolean;
    adminPhoneConfigured: boolean;
    preview: string;
}

/**
 * «Sugerencias de préstamo» en Configuración (docs/sugerencias-de-prestamo.md §6): SOMA le
 * pregunta por WhatsApp a UN socio a la vez si le interesa el préstamo que lo lleva al interés
 * mínimo del cierre; espera hasta 24 horas y pasa al siguiente. En prueba, la pregunta le llega a
 * la administración, que puede responder para probar.
 */
export default function LoanSuggestionsSetting({ groupId }: { groupId: string }) {
    const [status, setStatus] = useState<LoanSuggestionsStatus | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);
    const url = `/api/admin/groups/${encodeURIComponent(groupId)}/loan-suggestions/config`;

    const load = useCallback(async () => {
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            setStatus(await res.json() as LoanSuggestionsStatus);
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
        : !status.enabled ? 'Apagado' : status.test ? 'En prueba' : 'A los socios';
    const heroStatus = !status ? 'Consultando…'
        : !status.enabled ? 'Apagado: SOMA no le propone préstamos a nadie'
        : status.test ? 'En prueba: cada pregunta te llega a ti, de una en una'
        : 'Encendido: SOMA le pregunta a un socio a la vez';

    return <>
        <ModuleCard title="Sugerencias de préstamo" icon={Sprout} enabled={!!status?.enabled}
            description="SOMA le propone por WhatsApp, a un socio a la vez, el préstamo que lo lleva al interés mínimo del cierre."
            statusLabel={label} onClick={() => setOpen(true)} />
        {open && <SettingDialog label="Sugerencias de préstamo" onClose={() => setOpen(false)}>
            <section aria-labelledby="loan-suggestions-title" className="flex w-full flex-col gap-3 text-[#13251A]">
                <SettingHero id="loan-suggestions-title" icon={<Sprout size={24} />} title="Sugerencias de préstamo" active={!!status?.enabled}
                    status={heroStatus}
                    action={status && <GoldSwitch checked={status.enabled} disabled={busy} labelledBy="loan-suggestions-title"
                        onClick={() => void save({ enabled: !status.enabled, test: status.test }, status.enabled ? 'Sugerencias por WhatsApp apagadas' : 'Sugerencias por WhatsApp encendidas')} />} />

                {status && <SettingPanel label="A quién le llegan">
                    <div role="radiogroup" aria-label="A quién le llegan las sugerencias" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {[
                            { test: true, title: 'Prueba', text: 'Cada pregunta te llega a ti. Puedes responder 1, 2 o NO para probar: no se registra nada y nada le llega a los socios.' },
                            { test: false, title: 'A cada socio', text: 'Por privado, con la misma regla de siempre (jefe de familia, responsable de SOMA).' },
                        ].map((option) => {
                            const selected = status.test === option.test;
                            return (
                                <button key={option.title} type="button" role="radio" aria-checked={selected} disabled={busy}
                                    onClick={() => !selected && void save({ enabled: status.enabled, test: option.test }, option.test ? 'Ahora te llega a ti, en prueba' : 'Ahora le llega a cada socio')}
                                    className={`press flex min-h-11 flex-col items-start gap-0.5 rounded-2xl border-2 p-3 text-left transition disabled:opacity-50 ${selected ? 'border-[#1E4D2B] bg-[#EEF4EF]' : 'border-[#E3E8E4] bg-white hover:border-[#C9D6CC]'}`}>
                                    <span className="text-sm font-extrabold">{option.title}</span>
                                    <span className="text-[13px] leading-snug text-[#4B5A50]">{option.text}</span>
                                </button>
                            );
                        })}
                    </div>
                </SettingPanel>}

                <SettingPanel label="Cuándo y a quién">
                    <EffectRow glyph="1" title="Una persona a la vez"
                        text="Primero a quien más perdería en diciembre, sin préstamo vigente, al día y sin meses con atraso, y solo si el grupo tiene el dinero para ese préstamo." />
                    <EffectRow glyph="24" title="Espera hasta 24 horas"
                        text="Responde 1 o 2 y SOMA registra la solicitud (tú la apruebas como siempre). Si dice NO o no responde, SOMA le pregunta a la siguiente persona."
                        bg="#F5ECD3" fg="#7A5B12" />
                    <EffectRow glyph="↻" title="Cada mes, propuestas nuevas"
                        text="La ronda empieza el día siguiente al día de pago, de enero a noviembre, con las cifras al día. A cada socio se le pregunta una vez por mes. Solo de 9:30 a 20:00."
                        bg="#D6E1F2" fg="#1B3B6E" />
                </SettingPanel>

                {status && <SettingPanel label="Así se ve la pregunta (cifras de ejemplo)">
                    <WhatsAppMessagePreview message={status.preview} className="rounded-2xl bg-[#E7F3E4] p-4 text-sm leading-relaxed text-[#13251A]" />
                </SettingPanel>}

                {status && status.test && !status.adminPhoneConfigured && <SettingNote tone="lock">
                    No hay canal de administración ni teléfono del administrador configurado: en prueba no llegará nada.
                </SettingNote>}
                <SettingNote>Con esto apagado, cada socio igual ve en su sección Préstamo cuánto le falta para el interés mínimo; las opciones con «Pedir» solo las ve quien tiene la propuesta abierta.</SettingNote>
                {failed && <SettingNote tone="lock">No se pudo consultar. Recarga la página.</SettingNote>}
            </section>
        </SettingDialog>}
    </>;
}
