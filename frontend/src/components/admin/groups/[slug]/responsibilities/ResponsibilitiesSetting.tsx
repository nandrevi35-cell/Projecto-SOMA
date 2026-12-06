'use client';

import { useCallback, useEffect, useState } from 'react';
import { HeartHandshake } from 'lucide-react';
import ModuleCard from '@/components/admin/ModuleCard';
import { SettingDialog } from '../config/brand';
import { buildHouseholds, guaranteesByGuarantor, type ResponsibilitiesResponse } from '@/lib/families';
import ResponsibilitiesTab from './ResponsibilitiesTab';

/**
 * «Responsables y avales» en Configuración: una tarjeta como las demás que abre, en una ventana
 * amplia, a quién le llegan los avisos de quién y quién avala a cada socio nuevo
 * (docs/familias-y-avales.md).
 */
export default function ResponsibilitiesSetting({ groupSlug, onChanged }: { groupSlug: string; onChanged?: () => void }) {
    const [open, setOpen] = useState(false);
    const [status, setStatus] = useState<{ households: number; guarantors: number; withoutGuarantor: number; suggestions: number } | null>(null);
    const [failed, setFailed] = useState(false);

    const load = useCallback(async () => {
        try {
            const res = await fetch(`/api/admin/groups/${encodeURIComponent(groupSlug)}/responsibilities`, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            const data = await res.json() as ResponsibilitiesResponse;
            setStatus({
                households: buildHouseholds(data.members).length,
                guarantors: guaranteesByGuarantor(data.members).size,
                withoutGuarantor: data.members.filter((m) => m.isNew && !m.guarantorId).length,
                suggestions: data.suggestions.length,
            });
            setFailed(false);
        } catch { setFailed(true); }
    }, [groupSlug]);
    useEffect(() => { void load(); }, [load]);

    const label = failed ? 'Sin datos' : !status ? 'Consultando…'
        : status.withoutGuarantor > 0 ? `${status.withoutGuarantor} sin aval`
        : status.suggestions > 0 ? `${status.suggestions} sugerencias`
        : `${status.households} hogares · ${status.guarantors} avales`;

    return <>
        <ModuleCard title="Responsables y avales" icon={HeartHandshake} enabled={!!status && (status.households > 0 || status.guarantors > 0)}
            description="A quién le llegan los avisos de cada socio y quién avala a los nuevos."
            statusLabel={label} onClick={() => setOpen(true)} />
        {open && <SettingDialog label="Responsables y avales" wide onClose={() => { setOpen(false); void load(); }}>
            <ResponsibilitiesTab groupSlug={groupSlug} onChanged={onChanged} />
        </SettingDialog>}
    </>;
}
