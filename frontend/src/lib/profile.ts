import { DELETION_EXPLAINER, deletionStatusView, type DeletionRequest } from './accountDeletion';

// Perfil del socio (docs/perfil.md): datos que la página y la app dibujan igual. El backend
// valida todo de nuevo (backend/src/profile/profile-rules.ts).

/** Galería de avatares: `public/avatars/<id>.svg` (web) y `mobile/assets/avatars/<id>.png`. */
export const AVATARS = [
    { id: 'frasco', label: 'Frasco de ahorro' },
    { id: 'semilla', label: 'Semilla' },
    { id: 'sol', label: 'Sol' },
    { id: 'montana', label: 'Montaña' },
    { id: 'buho', label: 'Búho' },
    { id: 'gato', label: 'Gato' },
    { id: 'zorro', label: 'Zorro' },
    { id: 'colibri', label: 'Colibrí' },
    { id: 'pez', label: 'Pez' },
    { id: 'cactus', label: 'Cactus' },
    { id: 'luna', label: 'Luna' },
    { id: 'abeja', label: 'Abeja' },
] as const;

export type AvatarId = (typeof AVATARS)[number]['id'];

export const isAvatarId = (value: unknown): value is AvatarId =>
    typeof value === 'string' && AVATARS.some((avatar) => avatar.id === value);

export const avatarSrc = (id: string) => `/avatars/${id}.svg`;

export type ProfileField = 'fecha_nacimiento' | 'sexo' | 'nombres' | 'cedula';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface ProfileNames {
    first_name: string;
    middle_name: string | null;
    last_name: string;
    second_last_name: string | null;
}

export interface ProfileRequest {
    id: string;
    field: ProfileField;
    currentValue: Record<string, string | null> | null;
    requestedValue: Record<string, string | null>;
    note: string | null;
    status: RequestStatus;
    resolutionNote: string | null;
    resolvedAt: string | null;
    createdAt: string;
}

export interface MemberProfile {
    id: string;
    names: ProfileNames;
    fullName: string | null;
    greetingName: string;
    nickname: string | null;
    avatar: string | null;
    cedula: string;
    email: string | null;
    telefono: string | null;
    fechaNacimiento: string | null;
    sexo: 'F' | 'M' | null;
    whatsappVerified: boolean;
    passwordSet: boolean;
    memberSince: string | null;
    pendingPhone: { changeId: string; phone: string; expiresAt: string } | null;
    requests: ProfileRequest[];
    /** «Eliminar mi cuenta» (docs/eliminar-cuenta.md): la pendiente o la última respondida. */
    deletionRequest?: DeletionRequest | null;
}

export const FIELD_LABEL: Record<ProfileField, string> = {
    fecha_nacimiento: 'Fecha de nacimiento',
    sexo: 'Sexo',
    nombres: 'Nombres y apellidos',
    cedula: 'Cédula',
};

/** Fecha y sexo se cambian con aprobación; nombres y cédula se corrigen («Pedir corrección»). */
export const FIELD_ACTION: Record<ProfileField, string> = {
    fecha_nacimiento: 'Pedir cambio',
    sexo: 'Pedir cambio',
    nombres: 'Pedir corrección',
    cedula: 'Pedir corrección',
};

const LONG_DATE = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** «12 de marzo de 1990» para una fecha YYYY-MM-DD (sin correr de día por la zona horaria). */
export function birthDateText(value: string | null | undefined): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
    if (!match) return value ? String(value) : 'Sin registrar';
    return LONG_DATE.format(new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])));
}

export const sexoText = (value: string | null | undefined) => (value === 'F' ? 'Mujer' : value === 'M' ? 'Hombre' : 'Sin registrar');

/** «Apellidos - Nombres», como en todos los paneles. */
export function namesText(names: Partial<ProfileNames> | null | undefined): string {
    const surnames = [names?.last_name, names?.second_last_name].map((p) => (p || '').trim()).filter(Boolean).join(' ');
    const given = [names?.first_name, names?.middle_name].map((p) => (p || '').trim()).filter(Boolean).join(' ');
    return [surnames, given].filter(Boolean).join(' - ');
}

/** El valor de una solicitud, en palabras («Mujer», «12 de marzo de 1990»…). */
export function requestValueText(field: ProfileField, value: Record<string, string | null> | null | undefined): string {
    if (!value) return 'Sin registrar';
    switch (field) {
        case 'fecha_nacimiento': return birthDateText(value.fecha_nacimiento);
        case 'sexo': return sexoText(value.sexo);
        case 'nombres': return namesText(value as Partial<ProfileNames>) || 'Sin registrar';
        case 'cedula': return value.cedula || 'Sin registrar';
    }
}

export const STATUS_TEXT: Record<RequestStatus, string> = {
    pending: 'En revisión',
    approved: 'Aprobado',
    rejected: 'No aprobado',
    cancelled: 'Cancelado',
};

/** La solicitud pendiente de un dato, si la hay. */
export const pendingRequest = (profile: Pick<MemberProfile, 'requests'>, field: ProfileField) =>
    profile.requests.find((request) => request.field === field && request.status === 'pending') ?? null;

/** Iniciales para el avatar por defecto: primer nombre + primer apellido. */
export function initialsOf(names: Partial<ProfileNames> | null | undefined, fallback = ''): string {
    const first = (names?.first_name || fallback || '').trim()[0] ?? '';
    const last = (names?.last_name || '').trim()[0] ?? '';
    return (first + last).toUpperCase() || 'S';
}

/** El apodo como lo guarda el backend: espacios juntos y sin bordes; vacío = sin apodo. */
export function nicknameProblem(value: string): string | null {
    const text = value.replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (text.length > 30) return 'Hasta 30 letras.';
    if (!/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(text)) return 'Solo letras, espacios, puntos y guiones.';
    return null;
}

/** «09•••••4567» para mostrar el número sin exponerlo entero. */
export function phoneText(phone: string | null | undefined): string {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 6) return phone ? String(phone) : 'Sin registrar';
    return `${digits.slice(0, 2)}${'•'.repeat(Math.max(digits.length - 6, 2))}${digits.slice(-4)}`;
}

const SINCE = new Intl.DateTimeFormat('es-EC', { month: 'long', year: 'numeric', timeZone: 'America/Guayaquil' });

export type ProfileRowKind = 'request' | 'email' | 'phone';

export interface MobileProfileRow {
    key: ProfileField | 'email' | 'telefono';
    kind: ProfileRowKind;
    label: string;
    value: string;
    action: string;
    hint: string | null;
    badge: string | null;
    pending: { id: string; text: string } | null;
}

/**
 * El perfil ya en palabras para la app (docs/perfil.md): la app solo dibuja, como el resto de
 * sus pantallas. Mismas reglas que la web (`ProfileWorkspace`).
 */
export function buildMobileProfileView(profile: MemberProfile) {
    const request = (field: ProfileField, value: string): MobileProfileRow => {
        const pending = pendingRequest(profile, field);
        return {
            key: field, kind: 'request', label: FIELD_LABEL[field], value, action: FIELD_ACTION[field], hint: null, badge: null,
            pending: pending ? { id: pending.id, text: `En revisión: pediste «${requestValueText(field, pending.requestedValue)}».` } : null,
        };
    };
    const birth = /^\d{4}-\d{2}-\d{2}/.test(profile.fechaNacimiento || '') ? String(profile.fechaNacimiento).slice(0, 10) : '';
    return {
        greeting: profile.greetingName,
        fullName: profile.fullName || namesText(profile.names),
        since: profile.memberSince ? `En SOMA desde ${SINCE.format(new Date(profile.memberSince))}` : null,
        initials: initialsOf(profile.names),
        avatar: isAvatarId(profile.avatar) ? profile.avatar : null,
        nickname: profile.nickname,
        firstName: profile.names.first_name,
        cedula: profile.cedula,
        rows: [
            request('nombres', namesText(profile.names)),
            request('cedula', profile.cedula),
            request('fecha_nacimiento', birthDateText(profile.fechaNacimiento)),
            request('sexo', sexoText(profile.sexo)),
            { key: 'email', kind: 'email', label: 'Correo', value: profile.email || 'Sin registrar', action: 'Cambiar', hint: null, badge: null, pending: null },
            {
                key: 'telefono', kind: 'phone', label: 'WhatsApp', value: phoneText(profile.telefono),
                action: profile.pendingPhone ? 'Escribir código' : 'Cambiar',
                hint: profile.pendingPhone ? `Esperando el código enviado al ${phoneText(profile.pendingPhone.phone)}` : 'Aquí te llegan tus avisos de SOMA.',
                badge: profile.whatsappVerified ? 'Verificado' : null, pending: null,
            },
        ] satisfies MobileProfileRow[],
        pendingPhone: profile.pendingPhone ? { changeId: profile.pendingPhone.changeId, phone: profile.pendingPhone.phone, phoneText: phoneText(profile.pendingPhone.phone) } : null,
        phoneText: phoneText(profile.telefono),
        history: profile.requests.filter((r) => r.status !== 'pending').map((r) => ({
            id: r.id, status: r.status, statusText: STATUS_TEXT[r.status],
            text: `${FIELD_LABEL[r.field]}: ${requestValueText(r.field, r.requestedValue)}`, note: r.resolutionNote,
        })),
        editValues: {
            fecha_nacimiento: birth,
            sexo: profile.sexo ?? '',
            first_name: profile.names.first_name,
            middle_name: profile.names.middle_name ?? '',
            last_name: profile.names.last_name,
            second_last_name: profile.names.second_last_name ?? '',
            cedula: profile.cedula,
            email: profile.email ?? '',
        },
        avatars: AVATARS.map((a) => ({ id: a.id, label: a.label })),
        deletion: {
            requestId: profile.deletionRequest?.status === 'pending' ? profile.deletionRequest.id : null,
            status: deletionStatusView(profile.deletionRequest),
            explainer: DELETION_EXPLAINER,
        },
    };
}

/** El perfil que devuelve el backend, con su vista para la app. */
export function withMobileProfileView(data: unknown) {
    const profile = data as MemberProfile;
    if (!profile || typeof profile !== 'object' || !Array.isArray(profile.requests) || !profile.names) return data;
    return { ...profile, view: buildMobileProfileView(profile) };
}
