import { cookies, headers as requestHeaders } from 'next/headers';
import { clientIpFromHeaders } from './clientIp';
import { NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

interface SessionCookie {
    role?: string;
    id?: string;
    name?: string;
    token?: string;
}

async function getSessionToken(): Promise<string | undefined> {
    const cookieStore = await cookies();
    const raw = cookieStore.get('soma_session')?.value;
    if (!raw) return undefined;
    try {
        const session: SessionCookie = JSON.parse(raw);
        return session.token;
    } catch {
        return undefined;
    }
}

async function requestClientIp(): Promise<string | undefined> {
    try {
        return clientIpFromHeaders(await requestHeaders());
    } catch {
        return undefined; // fuera del contexto de una request (no debería pasar en un route handler)
    }
}

const RETRY_DELAYS_MS = [300, 900];

// Errores en los que la petición nunca llegó al backend (no se abrió la conexión): repetirla
// es seguro aunque sea un POST.
const NOT_SENT_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

function errorCode(error: unknown): string | undefined {
    const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
    const code = cause?.code ?? (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' ? code : undefined;
}

/**
 * ¿Se puede repetir esta petición tras un error de red? Una lectura, siempre. Una escritura
 * solo si nunca se envió: con un socket que se cae DESPUÉS de que Nest la recibió, repetir
 * un `POST /charges/batch-pay` registraba el mismo pago dos veces.
 */
export function canRetry(method: string | undefined, error: unknown): boolean {
    const verb = (method || 'GET').toUpperCase();
    if (verb === 'GET' || verb === 'HEAD') return true;
    const code = errorCode(error);
    return !!code && NOT_SENT_CODES.has(code);
}

export class UnsafeBackendPathError extends Error {
    constructor(path: string) { super(`Ruta del backend no válida: ${path.slice(0, 120)}`); }
}

/**
 * Las rutas se arman interpolando parámetros (`/charges/${id}`); un `..` en uno de ellos
 * llevaba a otra ruta del backend. No da más permisos (va con el JWT de quien llama), pero
 * no hay ningún motivo legítimo para que aparezca.
 */
export function assertSafeBackendPath(path: string): void {
    const pathname = path.split(/[?#]/)[0];
    const unsafe = !pathname.startsWith('/')
        || pathname.includes('\\')
        || pathname.split('/').some((segment) => segment === '..' || segment === '.' || /%2e|%2f|%5c/i.test(segment));
    if (unsafe) throw new UnsafeBackendPathError(path);
}

/**
 * Llama al backend NestJS adjuntando el JWT de la sesión actual (si existe)
 * como header Authorization. Úsalo cuando necesites la Response cruda.
 *
 * Reintenta los errores de red (solo lecturas, o escrituras que nunca se enviaron; ver canRetry): la VIP de
 * Docker Swarm queda momentáneamente sin tarea detrás durante un redeploy del
 * backend, y Node puede reusar un socket keep-alive ya muerto hacia esa VIP.
 * Un segundo intento fuerza una conexión nueva y normalmente se recupera solo.
 */
export async function backendFetch(path: string, options: RequestInit = {}, explicitToken?: string): Promise<Response> {
    assertSafeBackendPath(path);
    const token = explicitToken === undefined ? await getSessionToken() : explicitToken;
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> | undefined),
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    // El backend confía en un salto de proxy (trust proxy: 1), así que su req.ip pasa a
    // ser esta IP y el límite de intentos del login vuelve a ser por persona.
    const ip = await requestClientIp();
    if (ip) headers['X-Forwarded-For'] = ip;

    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        try {
            return await fetch(`${BACKEND_URL}${path}`, { ...options, headers, cache: 'no-store' });
        } catch (error) {
            lastError = error;
            const delay = RETRY_DELAYS_MS[attempt];
            if (delay === undefined || !canRetry(options.method, error)) break;
            console.warn(`[backendFetch] intento ${attempt + 1} falló para ${path}, reintentando en ${delay}ms:`, error);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
    throw lastError;
}

/**
 * Reenvía una request de un route handler al backend y devuelve un NextResponse
 * con el mismo body/status, manejando errores de red de forma consistente.
 * Reemplaza el patrón repetido de fetch+try/catch+NextResponse.json en cada route.
 */
export async function proxyToBackend(path: string, options: RequestInit = {}): Promise<NextResponse> {
    try {
        const res = await backendFetch(path, options);
        const data = await res.json().catch(() => null);
        return NextResponse.json(data, { status: res.status });
    } catch (error) {
        if (error instanceof UnsafeBackendPathError) {
            return NextResponse.json({ error: 'Ruta no válida' }, { status: 400 });
        }
        console.error(`[proxyToBackend] ${options.method || 'GET'} ${path} failed:`, error);
        return NextResponse.json({ error: 'Error de conexión con el backend' }, { status: 502 });
    }
}

/** Variante de proxyToBackend para requests con body JSON. */
export async function proxyJsonToBackend(path: string, method: string, body: unknown): Promise<NextResponse> {
    return proxyToBackend(path, {
        method,
        body: JSON.stringify(body),
    });
}
