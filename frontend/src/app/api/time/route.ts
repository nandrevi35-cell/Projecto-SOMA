import { NextResponse, NextRequest } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function GET() {
    try {
        const res = await fetch(`${BACKEND_URL}/time`, {
            cache: 'no-store'
        });

        if (!res.ok) {
            // Fallback to real time if backend is unavailable
            return NextResponse.json({
                isSimulated: false,
                systemTime: new Date().toISOString(),
                realTime: new Date().toISOString(),
                offset: 0
            });
        }

        const data = await res.json();
        return NextResponse.json(data);
    } catch (error) {
        console.error('Error fetching time config:', error);
        // Return real time as fallback
        return NextResponse.json({
            isSimulated: false,
            systemTime: new Date().toISOString(),
            realTime: new Date().toISOString(),
            offset: 0
        });
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        const res = await fetch(`${BACKEND_URL}/time`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });

        if (!res.ok) {
            return NextResponse.json({ error: 'Failed to set time' }, { status: res.status });
        }

        const data = await res.json();
        return NextResponse.json(data);
    } catch (error) {
        console.error('Error setting time:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
