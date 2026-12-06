import { cookies } from 'next/headers';
import { sessionCookieOptions } from './sessionCookie';

/**
 * Guarda la cookie `soma_session` a partir de una respuesta exitosa del backend
 * (`/auth/login` o `/auth/login/verify`, el segundo paso del administrador).
 */
export async function setSessionFromLogin(data: { role?: string; token?: string; user?: { id?: string; first_name?: string } }): Promise<void> {
    if (!data.token) return;
    const cookieStore = await cookies();
    const claims = JSON.parse(Buffer.from(data.token.split('.')[1], 'base64url').toString()) as { sid?: string };
    cookieStore.set('soma_session', JSON.stringify({
        role: data.role,
        id: data.user?.id,
        name: data.user?.first_name,
        token: data.token,
        sessionId: claims.sid,
    }), {
        ...sessionCookieOptions(),
        maxAge: 60 * 60 * 24, // 24 horas (el cierre por inactividad se encarga del corto plazo)
    });
}
