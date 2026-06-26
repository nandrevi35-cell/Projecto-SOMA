import { cookies } from 'next/headers';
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

/**
 * Llama al backend NestJS adjuntando el JWT de la sesión actual (si existe)
 * como header Authorization. Úsalo cuando necesites la Response cruda.
 */
export async function backendFetch(path: string, options: RequestInit = {}): Promise<Response> {
    const token = await getSessionToken();
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> | undefined),
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    return fetch(`${BACKEND_URL}${path}`, { ...options, headers });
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
