/**
 * Cuerpos de las peticiones que van a DTOs estrictos del backend. El ValidationPipe global
 * (`forbidNonWhitelisted`) rechaza la petición ENTERA si llega un campo que el DTO no
 * declara: así estuvieron rotos 4 meses el registro (mandaba `celular`) y la edición de
 * usuarios (mandaba la fila completa: id, created_at, group_names...). Se arma el cuerpo
 * con los campos exactos en vez de esparcir objetos.
 */

export interface RegistrationForm {
    first_name: string;
    middle_name: string;
    last_name: string;
    second_last_name: string;
    cedula: string;
    fechaNacimiento: string;
    telefono: string;
    email: string;
    password: string;
}

/** Campos de RegisterDto (backend/src/auth/dto/register.dto.ts). */
export function registrationPayload(form: RegistrationForm) {
    return {
        first_name: form.first_name,
        middle_name: form.middle_name,
        last_name: form.last_name,
        second_last_name: form.second_last_name,
        cedula: form.cedula,
        fechaNacimiento: form.fechaNacimiento,
        telefono: form.telefono,
        email: form.email,
        password: form.password,
    };
}

export interface EditableUser {
    first_name?: string;
    middle_name?: string;
    last_name?: string;
    second_last_name?: string;
    cedula?: string;
    email?: string;
    telefono?: string;
    fecha_nacimiento?: string;
}

/** Campos de UpdateUserDto (backend/src/auth/dto/update-user.dto.ts). */
export function userUpdatePayload(user: EditableUser) {
    return {
        first_name: user.first_name ?? '',
        middle_name: user.middle_name ?? '',
        last_name: user.last_name ?? '',
        second_last_name: user.second_last_name ?? '',
        cedula: user.cedula ?? '',
        email: user.email ?? '',
        telefono: user.telefono ?? '',
        ...(user.fecha_nacimiento ? { fecha_nacimiento: user.fecha_nacimiento.split('T')[0] } : {}),
    };
}

/** El backend responde `message` como texto o como lista (errores de validación). */
export function apiErrorMessage(data: unknown, fallback: string): string {
    const message = (data as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message.trim()) return message;
    if (Array.isArray(message) && message.length) return message.map(String).join('. ');
    return fallback;
}
