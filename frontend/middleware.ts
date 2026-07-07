import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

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

export function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;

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
        if (sessionData.role !== 'admin') {
            // Not an admin, redirect to user dashboard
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
        '/login',
    ],
};
