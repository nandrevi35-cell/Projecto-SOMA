/**
 * Administrador de un grupo (docs/admin-de-grupo.md): un socio marcado como «Admin» en
 * un grupo usa el panel de administración SOLO de ese grupo. Su sesión sigue siendo de
 * socio (`role: 'user'`); quien decide de verdad es el backend (`@GroupAdmin` +
 * `RolesGuard`). Estas reglas son la segunda barrera del middleware y la del panel:
 * le cierran de antemano lo que es de toda la plataforma (Usuarios, gestión personal,
 * canal de administración, Revisar Pagos general, la lista de todos los grupos).
 */

/** Proxies `/api/admin/*` que pueden servir a un grupo; el backend comprueba cuál. */
const GROUP_SCOPED_API: RegExp[] = [
    /^\/api\/admin\/(capital|charges|events|extra-savings|loan-requests|loans)\/./,
    /^\/api\/admin\/extra-activities(\/.*)?$/,
    /^\/api\/admin\/groups\/[^/]+(\/.*)?$/,
    /^\/api\/admin\/receipt-review\/(pending-for-group\/|pending-for-member|[0-9a-f-]{36}\/(image|dismiss|reprocess|retry-processing)$)/i,
];

export function groupAdminApiAllowed(pathname: string): boolean {
    if (pathname.includes('..')) return false;
    return GROUP_SCOPED_API.some((re) => re.test(pathname));
}

/** El grupo de una página `/admin/groups/<slug>`; `null` para cualquier otra página de admin. */
export function groupAdminPageSlug(pathname: string): string | null {
    const match = /^\/admin\/groups\/([^/]+)\/?$/.exec(pathname);
    return match ? decodeURIComponent(match[1]) : null;
}

/** Lo que el administrador de un grupo NO puede hacer (lo demás, sí). */
export interface AdminCapabilities {
    /** `main` = el administrador de SOMA; `group` = el admin de un grupo. */
    mode: 'main' | 'group';
    /** Cambiar cualquier configuración del grupo. */
    editConfig: boolean;
    /** Crear o borrar los valores del año (cuotas, gestión, agasajo) y sus fechas. */
    manageYearValues: boolean;
    /** Mover el Reloj Global. */
    changeClock: boolean;
    /** Mandar WhatsApp a mano («Ejecutar ahora», reenvíos, planes de préstamo). */
    sendWhatsApp: boolean;
    /** Agregar o quitar socios, nombrar admins, SOMA, cuentas adicionales, avales. */
    manageMembers: boolean;
}

export const MAIN_ADMIN: AdminCapabilities = {
    mode: 'main',
    editConfig: true,
    manageYearValues: true,
    changeClock: true,
    sendWhatsApp: true,
    manageMembers: true,
};

export const GROUP_ADMIN: AdminCapabilities = {
    mode: 'group',
    editConfig: false,
    manageYearValues: false,
    changeClock: false,
    sendWhatsApp: false,
    manageMembers: false,
};
