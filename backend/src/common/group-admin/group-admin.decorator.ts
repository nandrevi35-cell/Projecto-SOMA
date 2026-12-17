import { SetMetadata } from '@nestjs/common';

/**
 * Administrador de un grupo (docs/admin-de-grupo.md): un socio con
 * `group_members.is_group_admin = true` que usa el panel de administración SOLO de ese
 * grupo. Su sesión sigue siendo de rol `user`; una ruta `@Roles('admin')` le queda
 * abierta únicamente si además lleva `@GroupAdmin(...)`, y la guarda (`RolesGuard`)
 * comprueba que TODO lo que la petición toca —el grupo de la URL y cada cargo,
 * comprobante, préstamo o acción que nombre— pertenezca a un grupo que él administra.
 *
 * `read` = solo consulta; `write` = una acción que el usuario decidió permitirle
 * (pagos de Caja, préstamos y solicitudes, actividades, ingresos/salidas, suspensión y
 * cierre). Configuración, valores del año, reloj, envíos de WhatsApp a mano y socios
 * NUNCA llevan esta marca: lo vigila `group-admin-routes.spec.ts`.
 */
export const GROUP_ADMIN_KEY = 'groupAdmin';

export type GroupAdminAccess = 'read' | 'write';

/** Tablas cuyo id identifica a un grupo (ver `ENTITY_GROUP_SQL`). */
export type GroupEntity =
    | 'charge'
    | 'voucher'
    | 'loan'
    | 'loanRequest'
    | 'activity'
    | 'activitySale'
    | 'liquidityMovement'
    | 'liquiditySavingsPayment'
    | 'memberAction'
    | 'intake'
    | 'withdrawal';

export type GroupRefSource = 'param' | 'body' | 'query';

export interface GroupRef {
    /** `group` = id o slug del grupo; cualquier otra = id de esa tabla. */
    kind: 'group' | GroupEntity;
    from: GroupRefSource;
    key: string;
    /** El valor es una lista; con `field`, una lista de objetos y se lee `item[field]`. */
    many?: boolean;
    field?: string;
    /** Si falta en la petición no cuenta (p. ej. `intakeId` de un pago hecho a mano). */
    optional?: boolean;
}

export interface GroupAdminRule {
    access: GroupAdminAccess;
    refs: GroupRef[];
}

/** Abre una ruta de admin al administrador del grupo que resuelven `refs` (al menos una). */
export const GroupAdmin = (access: GroupAdminAccess, ...refs: GroupRef[]) => {
    if (refs.length === 0) throw new Error('@GroupAdmin necesita saber de qué grupo es la ruta');
    return SetMetadata(GROUP_ADMIN_KEY, { access, refs } satisfies GroupAdminRule);
};

/** El grupo (id o slug) en un parámetro de la ruta, p. ej. `:groupId`. */
export const groupParam = (key: string): GroupRef => ({ kind: 'group', from: 'param', key });
/** El grupo en el cuerpo de la petición. */
export const groupBody = (key: string, optional = false): GroupRef => ({ kind: 'group', from: 'body', key, optional });
/** Un registro de `kind` cuyo id viene en un parámetro de la ruta. */
export const entityParam = (kind: GroupEntity, key: string): GroupRef => ({ kind, from: 'param', key });
/** Un registro (o una lista, con `many`) cuyo id viene en el cuerpo. */
export const entityBody = (
    kind: GroupEntity,
    key: string,
    options: { many?: boolean; field?: string; optional?: boolean } = {},
): GroupRef => ({ kind, from: 'body', key, ...options });
