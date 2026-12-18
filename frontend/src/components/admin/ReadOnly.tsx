'use client';

import type { ReactNode } from 'react';
import { Eye } from 'lucide-react';
import { useAdminAccess } from '@/context/AdminAccessContext';

/**
 * El administrador de un grupo (docs/admin-de-grupo.md) VE la configuración, pero no la
 * cambia. Todo lo que va aquí dentro queda deshabilitado (un `<fieldset disabled>` alcanza
 * a cada input, select y botón), con una nota que dice por qué. El backend tampoco se lo
 * permitiría: esto solo evita que lo intente.
 */
export function useConfigReadOnly(): boolean {
    return !useAdminAccess().editConfig;
}

export function ReadOnlyNote({ children = 'Solo lectura: la configuración del grupo la cambia el administrador de SOMA.' }: { children?: ReactNode }) {
    return (
        <p className="mb-3 flex items-start gap-2 rounded-2xl border border-[#C9A24A]/40 bg-[#F8F1DF] px-3 py-2.5 text-sm font-semibold text-[#5C4712]">
            <Eye size={16} className="mt-0.5 shrink-0" aria-hidden />
            <span>{children}</span>
        </p>
    );
}

export function ConfigReadOnly({ children, note = true }: { children: ReactNode; note?: boolean }) {
    const readOnly = useConfigReadOnly();
    if (!readOnly) return <>{children}</>;
    return (
        <>
            {note && <ReadOnlyNote />}
            <fieldset disabled className="contents" aria-label="Configuración en solo lectura">
                {children}
            </fieldset>
        </>
    );
}
