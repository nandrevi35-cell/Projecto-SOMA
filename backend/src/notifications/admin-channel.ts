// Canal de administración (docs/canal-de-administracion.md): un grupo de WhatsApp donde SOMA
// le escribe al administrador todo lo operativo, para que su chat privado quede solo para lo
// que le llega como socio. Partes puras, sin base de datos.

/** Clave en `system_config`. */
export const ADMIN_CHANNEL_KEY = 'admin_channel';

export interface AdminChannelConfig {
    /** Chat del grupo de WhatsApp (`…@g.us`) o null si todavía no se vinculó. */
    jid: string | null;
    /** Código que vincula el canal al escribirlo en el grupo (mismo formato que el de un grupo de ahorro). */
    code: string | null;
    linkedAt: string | null;
}

const GROUP_JID = /^[0-9]+(-[0-9]+)?@g\.us$/;

export function isGroupJid(value: string | null | undefined): boolean {
    return GROUP_JID.test((value || '').trim());
}

/** Lee el valor de `system_config` tolerando filas viejas o a medias. */
export function parseAdminChannel(value: unknown): AdminChannelConfig {
    const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    const jid = typeof raw.jid === 'string' && isGroupJid(raw.jid) ? raw.jid.trim() : null;
    const code = typeof raw.code === 'string' && /^SOMA-[A-Z0-9]{4}$/.test(raw.code) ? raw.code : null;
    const linkedAt = jid && typeof raw.linkedAt === 'string' ? raw.linkedAt : null;
    return { jid, code, linkedAt };
}

/** Celular de Ecuador sin formato, para comparar (09… y 5939… son el mismo). */
export function phoneKey(phone: string | null | undefined): string {
    const digits = (phone || '').replace(/\D/g, '');
    return digits.startsWith('593') && digits.length === 12 ? `0${digits.slice(3)}` : digits;
}

/**
 * A dónde va un aviso de administración: al canal si está vinculado; si no, al privado del
 * administrador (`ADMIN_WHATSAPP_PHONE`). Null si no hay ninguno.
 */
export function adminDestination(config: AdminChannelConfig | null, privatePhone: string | null | undefined): string | null {
    if (config?.jid) return config.jid;
    const phone = (privatePhone || '').trim();
    return phone || null;
}

/**
 * Teléfonos de los administradores de un grupo de ahorro (`is_group_admin`) con el del
 * administrador de SOMA reemplazado por el canal. Los demás administradores siguen
 * recibiendo por su privado. Sin repetir destinos.
 */
export function withAdminChannel(phones: string[], privatePhone: string | null | undefined, destination: string | null): string[] {
    const adminKey = phoneKey(privatePhone);
    const seen = new Set<string>();
    const result: string[] = [];
    for (const phone of phones) {
        const target = adminKey && phoneKey(phone) === adminKey && destination ? destination : phone;
        const key = isGroupJid(target) ? target : phoneKey(target);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        result.push(target);
    }
    return result;
}
