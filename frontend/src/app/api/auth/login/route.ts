import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

export async function POST(request: Request) {
    try {
        const body = await request.json();

        const res = await fetch('http://127.0.0.1:3001/auth/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
        });

        const data = await res.json();

        if (data.success) {
            // Set Secure Cookie
            const cookieStore = await cookies();
            const sessionData = JSON.stringify({
                role: data.role,
                id: data.user?.id,
                name: data.user?.first_name
            });

            cookieStore.set('soma_session', sessionData, {
                httpOnly: true,
                secure: false, // Changed to false for non-SSL environment
                sameSite: 'lax',
                path: '/',
                maxAge: 60 * 60 * 24 // 24 hours (Auto-logout will handle short term idle)
            });
        }

        return NextResponse.json(data);
    } catch (error) {
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
