'use client';

import { createContext, useContext } from 'react';
import { GROUP_ADMIN, MAIN_ADMIN, type AdminCapabilities } from '@/lib/groupAdminAccess';

/**
 * Qué puede hacer quien mira el panel de administración: el administrador de SOMA todo;
 * el administrador de un grupo (docs/admin-de-grupo.md) ve todo de su grupo pero no
 * configura, no crea ni borra valores del año, no mueve el reloj, no envía WhatsApp a
 * mano y no gestiona socios. Solo decide qué se MUESTRA: el backend vuelve a comprobarlo.
 */
const AdminAccessContext = createContext<AdminCapabilities>(MAIN_ADMIN);

export function AdminAccessProvider({ mode, children }: { mode: AdminCapabilities['mode']; children: React.ReactNode }) {
    return (
        <AdminAccessContext.Provider value={mode === 'group' ? GROUP_ADMIN : MAIN_ADMIN}>
            {children}
        </AdminAccessContext.Provider>
    );
}

export function useAdminAccess(): AdminCapabilities {
    return useContext(AdminAccessContext);
}
