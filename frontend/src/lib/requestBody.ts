/**
 * Límites de tamaño de los cuerpos que llegan por /api.
 *
 * Sin límite, una ruta pública como /api/auth/register parseaba cualquier tamaño de JSON
 * (y el backend aceptaba hasta 50 MB) antes de que nada comprobara sesión ni intentos:
 * unas decenas de peticiones grandes bastaban para llenar la memoria del servidor.
 */

/** Cuerpo máximo de las rutas públicas de acceso (login, registro, recuperación). */
export const AUTH_BODY_LIMIT = 16 * 1024;
/** Cuerpo máximo de una ruta /api cualquiera. */
export const API_BODY_LIMIT = 1024 * 1024;
/** Cuerpo máximo de los proxys del panel (PDF de bienvenida y pruebas del cierre en base64). */
export const ADMIN_API_BODY_LIMIT = 12 * 1024 * 1024;

export class BodyTooLargeError extends Error {
    constructor() { super('El contenido enviado es demasiado grande.'); }
}

export class InvalidJsonError extends Error {
    constructor() { super('Solicitud no válida.'); }
}

/** Límite de la ruta según su prefijo (lo usa el middleware con `content-length`). */
export function bodyLimitFor(pathname: string): number {
    if (pathname.startsWith('/api/auth/') || pathname === '/api/mobile/auth/login') return AUTH_BODY_LIMIT;
    if (pathname.startsWith('/api/admin/')) return ADMIN_API_BODY_LIMIT;
    return API_BODY_LIMIT;
}

/** `true` si el `content-length` declarado supera el límite (sin cabecera no se puede saber). */
export function declaredLengthExceeds(contentLength: string | null, limit: number): boolean {
    if (!contentLength) return false;
    const length = Number(contentLength);
    return Number.isFinite(length) && length > limit;
}

/**
 * Lee y parsea el JSON de una request sin pasar de `limit` bytes, aunque venga sin
 * `content-length` (cuerpo por partes): corta la lectura en cuanto lo supera.
 */
export async function readJsonLimited(request: Request, limit = AUTH_BODY_LIMIT): Promise<unknown> {
    if (declaredLengthExceeds(request.headers.get('content-length'), limit)) throw new BodyTooLargeError();
    const reader = request.body?.getReader();
    if (!reader) throw new InvalidJsonError();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
            await reader.cancel().catch(() => undefined);
            throw new BodyTooLargeError();
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try {
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        throw new InvalidJsonError();
    }
}

/** Respuesta 413/400 para los errores de `readJsonLimited`; `null` si es otro error. */
export function bodyErrorResponse(error: unknown): Response | null {
    if (error instanceof BodyTooLargeError) return Response.json({ message: error.message }, { status: 413 });
    if (error instanceof InvalidJsonError) return Response.json({ message: error.message }, { status: 400 });
    return null;
}
