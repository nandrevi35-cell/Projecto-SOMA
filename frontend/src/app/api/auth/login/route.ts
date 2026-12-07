import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { backendFetch } from '@/lib/backendFetch';
import { sessionCookieOptions } from '@/lib/sessionCookie';
import { bodyErrorResponse, readJsonLimited } from '@/lib/requestBody';
import { loginResponseForBrowser } from '@/lib/loginResponse';

export async function POST(request: Request) {
    let body: unknown;
    try {
        body = await readJsonLimited(request);
    } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return response;
        throw error;
    }
    try {
        const res = await backendFetch('/auth/login', {
            method: 'POST',
            body: JSON.stringify(body),
        });

        const data = await res.json();

        if (data.success) {
            // Set Secure Cookie
            const cookieStore = await cookies();
            const sessionData = JSON.stringify({
                role: data.role,
                id: data.user?.id,
                name: data.user?.first_name,
                token: data.token,
                sessionId: JSON.parse(Buffer.from(data.token.split('.')[1], 'base64url').toString()).sid,
            });

            cookieStore.set('soma_session', sessionData, {
                ...sessionCookieOptions(),
                maxAge: 60 * 60 * 24 // 24 hours (Auto-logout will handle short term idle)
            });
        }

        // El JWT vive solo en la cookie httpOnly: el JavaScript del navegador no lo necesita.
        return NextResponse.json(loginResponseForBrowser(data), { status: res.status });
    } catch (error) {
        console.error('[auth/login] Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
