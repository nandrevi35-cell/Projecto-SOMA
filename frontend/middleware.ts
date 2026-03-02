import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Routes that require authentication
const protectedRoutes = ['/dashboard', '/groups'];

// Routes that require admin role
const adminRoutes = ['/admin'];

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

    // Check if it's a protected route
    const isProtectedRoute = protectedRoutes.some(route => pathname.startsWith(route));
    const isAdminRoute = adminRoutes.some(route => pathname.startsWith(route));

    // If protected route and no session, redirect to login
    if (isProtectedRoute && !sessionCookie) {
        const loginUrl = new URL('/login', request.url);
        loginUrl.searchParams.set('reason', 'session');
        return NextResponse.redirect(loginUrl);
    }

    // If admin route, check for admin session
    if (isAdminRoute) {
        if (!sessionCookie) {
            const loginUrl = new URL('/login', request.url);
            loginUrl.searchParams.set('reason', 'session');
            return NextResponse.redirect(loginUrl);
        }

        // Parse session to check role
        try {
            const sessionData = JSON.parse(sessionCookie.value);
            if (sessionData.role !== 'admin') {
                // Not an admin, redirect to user dashboard
                return NextResponse.redirect(new URL('/dashboard', request.url));
            }
        } catch (e) {
            // Invalid session, redirect to login
            const loginUrl = new URL('/login', request.url);
            loginUrl.searchParams.set('reason', 'invalid');
            return NextResponse.redirect(loginUrl);
        }
    }

    // If user is logged in and tries to access login page, redirect to appropriate dashboard
    if (pathname === '/login' && sessionCookie) {
        try {
            const sessionData = JSON.parse(sessionCookie.value);
            if (sessionData.role === 'admin') {
                return NextResponse.redirect(new URL('/admin/users', request.url));
            } else {
                return NextResponse.redirect(new URL('/dashboard', request.url));
            }
        } catch (e) {
            // Invalid session, allow access to login
        }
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
