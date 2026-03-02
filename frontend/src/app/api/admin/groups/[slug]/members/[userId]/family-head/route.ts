import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ slug: string, userId: string }> }
) {
    try {
        const { slug, userId } = await context.params;
        const body = await request.json();

        const res = await fetch(`${BACKEND_URL}/groups/${slug}/members/${userId}/family-head`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });

        if (!res.ok) {
            const error = await res.json();
            return NextResponse.json(
                { error: error.message || 'Error updating family head' },
                { status: res.status }
            );
        }

        const data = await res.json();
        return NextResponse.json(data, { status: 200 });

    } catch (error) {
        console.error('API POST Family Head Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
