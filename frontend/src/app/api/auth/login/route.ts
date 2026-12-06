import { NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';
import { bodyErrorResponse, readJsonLimited } from '@/lib/requestBody';
import { loginResponseForBrowser } from '@/lib/loginResponse';
import { setSessionFromLogin } from '@/lib/loginSession';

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
        if (data.success) await setSessionFromLogin(data);

        // El JWT vive solo en la cookie httpOnly: el JavaScript del navegador no lo necesita.
        // Con segundo factor (admin) llega `secondFactor` + `challengeId`, sin sesión todavía.
        return NextResponse.json(loginResponseForBrowser(data), { status: res.status });
    } catch (error) {
        console.error('[auth/login] Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
