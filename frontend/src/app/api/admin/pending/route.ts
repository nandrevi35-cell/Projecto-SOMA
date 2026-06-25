import { NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function GET() {
    try {
        // In a real app, you would check for Admin session/token here
        const res = await fetch(`${BACKEND_URL}/auth/admin/pending`, {
            cache: 'no-store'
        });

        const data = await res.json();
        return NextResponse.json(data);
    } catch (error) {
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
