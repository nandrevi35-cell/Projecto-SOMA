'use client';

import { useCallback, useEffect, useState } from 'react';
import { Briefcase } from 'lucide-react';
import ModuleCard from '@/components/admin/ModuleCard';
import { SettingDialog } from '../config/brand';
import AdminFeePayoutPanel from './AdminFeePayoutPanel';

/** Tarjeta de Configuración que abre «Gestión a la administración» (docs/pago-de-gestion.md). */
export default function AdminFeePayoutSetting({ groupId }: { groupId: string }) {
    const [open, setOpen] = useState(false);
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const load = useCallback(async () => {
        try {
            const res = await fetch(`/api/admin/charges/group/${encodeURIComponent(groupId)}/admin-fee-payouts`, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            const body = await res.json() as { config?: { enabled?: boolean } };
            setEnabled(body.config?.enabled === true);
        } catch { setEnabled(null); }
    }, [groupId]);
    useEffect(() => { void load(); }, [load, open]);

    return <>
        <ModuleCard title="Gestión a la administración" icon={Briefcase} enabled={enabled === true}
            description="Cada mes, el día siguiente al vencimiento, la gestión pasa a la cuenta personal de la administración."
            statusLabel={enabled === null ? 'Consultando…' : enabled ? 'Encendido' : 'Apagado'} onClick={() => setOpen(true)} />
        {open && <SettingDialog label="Gestión a la administración" onClose={() => setOpen(false)}>
            <AdminFeePayoutPanel groupId={groupId} />
        </SettingDialog>}
    </>;
}
