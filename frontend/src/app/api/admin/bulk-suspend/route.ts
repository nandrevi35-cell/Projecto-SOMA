import { NextResponse } from 'next/server';

export async function POST(request: Request) {
    const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';
    try {
        const body = await request.json();
        const res = await fetch(`${BACKEND_URL}/auth/admin/bulk-suspend`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const data = await res.json();
        return NextResponse.json(data);
    } catch (error) {
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
