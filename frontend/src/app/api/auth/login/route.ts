import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { backendFetch } from '@/lib/backendFetch';

export async function POST(request: Request) {
    try {
        const body = await request.json();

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
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
                path: '/',
                maxAge: 60 * 60 * 24 // 24 hours (Auto-logout will handle short term idle)
            });
        }

        return NextResponse.json(data, { status: res.status });
    } catch (error) {
        console.error('[auth/login] Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
