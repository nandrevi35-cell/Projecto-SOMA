import { NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';
import { bodyErrorResponse, readJsonLimited } from '@/lib/requestBody';
import { loginResponseForBrowser } from '@/lib/loginResponse';
import { setSessionFromLogin } from '@/lib/loginSession';

/** Segundo paso del ingreso del administrador: el código que llegó por WhatsApp. */
export async function POST(request: Request) {
    let body: { challengeId?: unknown; code?: unknown };
    try {
        body = ((await readJsonLimited(request)) ?? {}) as typeof body;
    } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return response;
        throw error;
    }
    try {
        const res = await backendFetch('/auth/login/verify', {
            method: 'POST',
            body: JSON.stringify({ challengeId: body.challengeId, code: body.code }),
        });
        const data = await res.json();
        if (data.success) await setSessionFromLogin(data);
        return NextResponse.json(loginResponseForBrowser(data), { status: res.status });
    } catch (error) {
        console.error('[auth/login/verify] Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
