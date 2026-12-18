import React from 'react';
import { useMobileAdminShell } from '@/components/admin/MobileAdminShell';
import { ArrowLeft, CalendarRange } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAdminAccess } from '@/context/AdminAccessContext';

interface GroupHeaderProps {
    savingConfig: boolean;
    cycleYear: number;
}

export default function GroupHeader({ savingConfig, cycleYear }: GroupHeaderProps) {
    const router = useRouter();
    const mobile = useMobileAdminShell();
    const groupAdmin = useAdminAccess().mode === 'group';
    const backHref = groupAdmin ? '/dashboard' : '/admin/groups';
    if (mobile) return savingConfig ? <p role="status" className="mb-3 text-sm font-semibold text-emerald-700">Guardando cambios…</p> : null;

    return (
        <>
        {/* En el celular el nombre del grupo, el ciclo y "volver" ya están en la barra superior. */}
        {savingConfig && <p role="status" className="mb-3 text-sm font-semibold text-emerald-700 lg:hidden">Guardando cambios…</p>}
        <div className="mb-6 hidden flex-wrap items-center justify-between gap-3 lg:flex">
            <button
                onClick={() => router.push(backHref)}
                className="flex items-center gap-2 text-slate-500 hover:text-slate-900 transition-colors font-medium"
            >
                <ArrowLeft className="w-5 h-5" /> {groupAdmin ? 'Volver a mi panel' : 'Volver a Grupos'}
            </button>
            <span className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
                <CalendarRange className="h-4 w-4" aria-hidden="true" />
                Inicio: enero {cycleYear} · Fin: diciembre {cycleYear}
            </span>
            {savingConfig && (
                <span className="text-xs font-bold text-emerald-600 bg-emerald-100 px-3 py-1 rounded-full animate-pulse">
                    Guardando cambios...
                </span>
            )}
        </div>
        </>
    );
}
