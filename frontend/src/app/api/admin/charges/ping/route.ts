import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function GET(req: NextRequest) {
    try {
        console.log('Proxying ping to:', `${BACKEND_URL}/charges/ping`);
        const res = await fetch(`${BACKEND_URL}/charges/ping`);
        const data = await res.json();
        return NextResponse.json(data);
    } catch (error: any) {
        console.error('Ping proxy error:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
