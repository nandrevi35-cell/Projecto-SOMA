import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function GET(req: NextRequest, context: { params: Promise<{ groupId: string; month: string }> }) {
    try {
        const { groupId, month } = await context.params;
        const res = await fetch(`${BACKEND_URL}/charges/group/${groupId}/collections/${month}`);
        const data = await res.json();
        if (!res.ok) return NextResponse.json(data, { status: res.status });
        return NextResponse.json(data);
    } catch (error: any) {
        return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
    }
}
