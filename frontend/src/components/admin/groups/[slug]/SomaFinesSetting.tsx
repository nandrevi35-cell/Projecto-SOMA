'use client';

import { useCallback, useEffect, useState } from 'react';
import { Landmark } from 'lucide-react';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/apiPayloads';
import ModuleCard from '@/components/admin/ModuleCard';
import { EffectRow, GoldSwitch, SettingDialog, SettingHero, SettingNote, SettingPanel } from './config/brand';

interface SomaFinesStatus {
    enabled: boolean;
    /** Multas cobradas en el grupo (esté o no encendida la opción). */
    collected: number;
    count: number;
    members: number;
}

const money = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });

/**
 * «Multas al Fondo SOMA» en Configuración del grupo (docs/multas-al-fondo-soma.md): encendida,
 * toda multa cobrada del ciclo sale de la caja del grupo y pasa al Fondo SOMA, que se ve en la
 * gestión personal del administrador. Apagada, las multas se quedan en la caja del grupo.
 */
export default function SomaFinesSetting({ groupId }: { groupId: string }) {
    const [status, setStatus] = useState<SomaFinesStatus | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState(false);
    const url = `/api/admin/charges/group/${encodeURIComponent(groupId)}/soma-fines`;

    const load = useCallback(async () => {
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            setStatus(await res.json() as SomaFinesStatus);
            setFailed(false);
        } catch { setFailed(true); }
    }, [url]);
    useEffect(() => { void load(); }, [load]);

    async function toggle() {
        if (!status || busy) return;
        setBusy(true);
        try {
            const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !status.enabled }) });
            const body: unknown = await res.json().catch(() => null);
            if (!res.ok) throw new Error(apiErrorMessage(body, 'No se pudo guardar'));
            setStatus(body as SomaFinesStatus);
            toast.success(status.enabled ? 'Las multas vuelven a la caja del grupo' : 'Las multas pasan al Fondo SOMA');
            // La tarjeta «Capital disponible» y el estado de cuenta cambian.
            window.dispatchEvent(new Event('admin-fee-payouts-changed'));
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo guardar');
        } finally { setBusy(false); }
    }

    const amount = status ? money.format(status.collected) : '';
    const label = failed ? 'Sin datos' : !status ? 'Consultando…' : status.enabled ? `${amount} en el fondo` : 'Se quedan en el grupo';

    return <>
        <ModuleCard title="Multas al Fondo SOMA" icon={Landmark} enabled={!!status?.enabled}
            description="Las multas cobradas salen de la caja del grupo y pasan al Fondo SOMA."
            statusLabel={label} onClick={() => setOpen(true)} />
        {open && <SettingDialog label="Multas al Fondo SOMA" onClose={() => setOpen(false)}>
            <section aria-labelledby="soma-fines-title" className="flex w-full flex-col gap-3 text-[#13251A]">
                <SettingHero id="soma-fines-title" icon={<Landmark size={24} />} title="Multas al Fondo SOMA" active={!!status?.enabled}
                    status={!status ? 'Consultando…' : status.enabled ? 'Encendida: las multas son del Fondo SOMA' : 'Apagada: las multas se quedan en la caja del grupo'}
                    action={status && <GoldSwitch checked={status.enabled} disabled={busy} labelledBy="soma-fines-title" onClick={() => void toggle()} />} />

                {status && <SettingPanel label="Multas cobradas en este grupo">
                    <p className="font-display text-3xl font-extrabold tabular-nums text-[#1E4D2B]">{amount}</p>
                    <p className="text-sm text-[#4B5A50]">
                        {status.count === 0 ? 'Todavía no se ha cobrado ninguna multa.'
                            : `${status.count} ${status.count === 1 ? 'multa' : 'multas'} de ${status.members} ${status.members === 1 ? 'socio' : 'socios'}, contando las pagadas con ahorro y las multas fijadas al suspender.`}
                    </p>
                </SettingPanel>}

                <SettingPanel label="Cómo funciona">
                    <EffectRow glyph="−" title="Sale de la caja del grupo" text="Cada multa deja de contar en la caja el mismo día en que se cobró: no se presta ni entra al cierre del ciclo." />
                    <EffectRow glyph="S" title="Aparece como Fondos de SOMA" text="En tu gestión personal, el total se separa en Dinero propio, Grupos gestionados y Fondos de SOMA. El total que manejas no cambia." bg="#F5ECD3" fg="#7A5B12" />
                    <EffectRow glyph="↺" title="Cuenta todo el ciclo" text="Al encenderla pasan todas las multas cobradas del grupo, también las de antes. Si la apagas, vuelven a la caja." bg="#D6E1F2" fg="#1B3B6E" />
                </SettingPanel>

                <SettingNote tone="info">A los socios no se les avisa nada: la multa se cobra igual, solo cambia a dónde va el dinero.</SettingNote>
                {failed && <SettingNote tone="lock">No se pudo consultar. Recarga la página.</SettingNote>}
            </section>
        </SettingDialog>}
    </>;
}
