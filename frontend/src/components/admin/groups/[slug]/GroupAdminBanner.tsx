'use client';

import { ShieldCheck } from 'lucide-react';
import { useAdminAccess } from '@/context/AdminAccessContext';

/**
 * Franja de la vista del administrador de un grupo (docs/admin-de-grupo.md): le recuerda
 * qué puede hacer aquí y qué queda en manos del administrador de SOMA. Solo en Miembros,
 * la primera pantalla, para no restarle espacio a Caja en el celular.
 */
export default function GroupAdminBanner() {
    if (useAdminAccess().mode !== 'group') return null;
    return (
        <section aria-label="Vista de administrador del grupo" className="relative mb-4 overflow-hidden rounded-[26px] bg-[#1E4D2B] p-4 text-[#F6F5F0] sm:p-5">
            <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:radial-gradient(#C9A24A_1px,transparent_1px)] [background-size:14px_14px]" />
            <div className="relative flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#C9A24A] text-[#13251A]"><ShieldCheck className="h-6 w-6" aria-hidden /></span>
                <div className="min-w-0">
                    <p className="font-display text-lg font-extrabold leading-tight">Administras este grupo</p>
                    <p className="mt-1 text-sm text-[#CFE0D2]">
                        Cobras en Caja, manejas préstamos, actividades, suspensiones y el cierre. La configuración,
                        los valores del año, el reloj y los avisos por WhatsApp los maneja el administrador de SOMA.
                    </p>
                </div>
            </div>
        </section>
    );
}
