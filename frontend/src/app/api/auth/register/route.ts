import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        // Forward request to backend
        const response = await fetch(`${BACKEND_URL}/auth/register`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
        });

        const data = await response.json();

        return NextResponse.json(data, { status: response.status });
    } catch (error) {
        console.error('API route error:', error);
        return NextResponse.json(
            { success: false, message: 'Error connecting to backend' },
            { status: 500 }
        );
    }
}
