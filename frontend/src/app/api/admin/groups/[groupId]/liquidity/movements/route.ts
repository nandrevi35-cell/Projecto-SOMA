import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function GET(
    request: NextRequest,
    context: { params: Promise<{ groupId: string }> }
) {
    try {
        const { groupId } = await context.params;
        const { searchParams } = new URL(request.url);
        const period = searchParams.get('period');

        const res = await fetch(`${BACKEND_URL}/groups/${groupId}/liquidity/movements?period=${period}`, {
            cache: 'no-store'
        });

        if (!res.ok) {
            return NextResponse.json(
                { error: 'Failed to fetch movements from backend' },
                { status: res.status }
            );
        }

        const data = await res.json();
        return NextResponse.json(data);
    } catch (error: any) {
        console.error('API GET Liquidity Movements Error:', error);
        return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
    }
}

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ groupId: string }> }
) {
    try {
        const { groupId } = await context.params;
        const body = await request.json();

        const res = await fetch(`${BACKEND_URL}/groups/${groupId}/liquidity/movements`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        if (!res.ok) {
            const errorData = await res.json();
            return NextResponse.json(errorData, { status: res.status });
        }

        const data = await res.json();
        return NextResponse.json(data);
    } catch (error: any) {
        console.error('API POST Liquidity Movement Error:', error);
        return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
    }
}
