import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { bodyLimitFor, declaredLengthExceeds } from './src/lib/requestBody';
import { groupAdminApiAllowed, groupAdminPageSlug } from './src/lib/groupAdminAccess';

// Routes that require authentication
const protectedRoutes = ['/dashboard', '/groups'];

// Routes that require admin role
const adminRoutes = ['/admin'];

// El middleware corre en Edge runtime -- no hay Buffer, se decodifica el payload del
// JWT (sin verificar firma, eso ya lo hace el backend) solo para leer `exp` y cortar
// acá mismo una sesión vencida, en vez de dejar pasar la cookie vieja y que cada
// página se entere recién cuando el backend responde 401.
function isTokenExpired(token: string | undefined): boolean {
    if (!token) return true;
    try {
        const payloadB64 = token.split('.')[1];
        const json = atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/'));
        const payload = JSON.parse(json);
        if (!payload.exp) return false;
        return Date.now() >= payload.exp * 1000;
    } catch {
        return true;
    }
}

/** El backend (mismo valor por defecto que `lib/backendFetch.ts`). */
function tutorialsBackend(): string {
    return process.env.BACKEND_URL || 'http://127.0.0.1:3001';
}

export function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;

    // Cuerpos enormes se cortan antes de que cualquier ruta los parsee (sin sesión de por
    // medio, unas pocas peticiones de decenas de MB llenaban la memoria del servidor).
    if (pathname.startsWith('/api/') && declaredLengthExceeds(request.headers.get('content-length'), bodyLimitFor(pathname))) {
        return NextResponse.json({ message: 'El contenido enviado es demasiado grande.' }, { status: 413 });
    }

    // Videos tutoriales (`prestamo.mp4` y su portada `.jpg`): se reescriben DIRECTO al backend
    // (`GET /tutorials/:archivo`, público). Una ruta de API de Next no sirve: Next 16 quita el
    // Content-Length de sus respuestas, y sin él Cloudflare no atiende los pedidos por rango y
    // el iPhone no reproduce el video. La reescritura externa pasa las cabeceras tal cual.
    const tutorial = /^\/api\/tutoriales\/([a-z]{1,20}\.(?:mp4|jpg))$/.exec(pathname);
    if (tutorial) {
        return NextResponse.rewrite(new URL(`/tutorials/${tutorial[1]}`, tutorialsBackend()));
    }

    // Segunda barrera para los proxies del panel: una sesión que no es de admin no llega al
    // backend por /api/admin/*. El backend sigue siendo quien autoriza (este JWT no se
    // verifica aquí); esto evita depender solo de que cada ruta del backend tenga @Roles bien.
    if (pathname.startsWith('/api/admin')) {
        let role: string | undefined;
        try {
            const raw = request.cookies.get('soma_session')?.value;
            const parsed = raw ? JSON.parse(raw) : null;
            role = parsed && !isTokenExpired(parsed.token) ? parsed.role : undefined;
        } catch {
            role = undefined;
        }
        // Un socio puede ser administrador de un grupo (docs/admin-de-grupo.md): llega solo a
        // los proxies que sirven a un grupo, y el backend comprueba que sea el suyo.
        if (role === 'admin' || (role === 'user' && groupAdminApiAllowed(pathname))) return NextResponse.next();
        return NextResponse.json({ message: 'No autorizado' }, { status: role ? 403 : 401 });
    }

    // Skip middleware for static files and API routes
    if (
        pathname.startsWith('/_next') ||
        pathname.startsWith('/api') ||
        pathname.includes('.') // Files with extensions (images, etc.)
    ) {
        return NextResponse.next();
    }

    // Get session cookie
    const sessionCookie = request.cookies.get('soma_session');

    let sessionData: { role?: string; token?: string } | null = null;
    let sessionInvalid = false;
    if (sessionCookie) {
        try {
            sessionData = JSON.parse(sessionCookie.value);
            if (isTokenExpired(sessionData?.token)) {
                sessionData = null;
                sessionInvalid = true;
            }
        } catch {
            sessionData = null;
            sessionInvalid = true;
        }
    }

    // Check if it's a protected route
    const isProtectedRoute = protectedRoutes.some(route => pathname.startsWith(route));
    const isAdminRoute = adminRoutes.some(route => pathname.startsWith(route));

    const redirectToLogin = (reason: string) => {
        const loginUrl = new URL('/login', request.url);
        loginUrl.searchParams.set('reason', reason);
        const response = NextResponse.redirect(loginUrl);
        if (sessionInvalid) response.cookies.delete('soma_session');
        return response;
    };

    // If protected route and no valid session, redirect to login
    if (isProtectedRoute && !sessionData) {
        return redirectToLogin(sessionInvalid ? 'expired' : 'session');
    }

    // If admin route, check for admin session
    if (isAdminRoute) {
        if (!sessionData) {
            return redirectToLogin(sessionInvalid ? 'expired' : 'session');
        }
        // Un socio solo entra a la página de UN grupo (la que administra; lo comprueba su
        // layout contra el backend). El resto del panel es del administrador de SOMA.
        if (sessionData.role !== 'admin' && !(sessionData.role === 'user' && groupAdminPageSlug(pathname))) {
            return NextResponse.redirect(new URL('/dashboard', request.url));
        }
    }

    // If user is logged in (sesión válida, no vencida) and tries to access login page,
    // redirect to the appropriate dashboard
    if (pathname === '/login' && sessionData) {
        if (sessionData.role === 'admin') {
            return NextResponse.redirect(new URL('/admin', request.url));
        } else {
            return NextResponse.redirect(new URL('/dashboard', request.url));
        }
    }

    if (pathname === '/login' && sessionInvalid) {
        // Cookie presente pero vencida/corrupta: dejar pasar a login mostrando el
        // motivo, y de paso limpiar la cookie vieja.
        const response = NextResponse.next();
        response.cookies.delete('soma_session');
        return response;
    }

    return NextResponse.next();
}

export const config = {
    matcher: [
        '/dashboard/:path*',
        '/groups/:path*',
        '/admin/:path*',
        '/api/:path*',
        '/login',
    ],
};
