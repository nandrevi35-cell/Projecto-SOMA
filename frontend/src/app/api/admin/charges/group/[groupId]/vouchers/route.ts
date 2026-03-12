
import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ groupId: string }> }
) {
    try {
        const { groupId } = await params;
        const period = req.nextUrl.searchParams.get('period');

        // Proxy to NestJS backend
        const qs = period ? `?period=${encodeURIComponent(period)}` : '';
        const res = await fetch(`${BACKEND_URL}/charges/group/${groupId}/vouchers${qs}`, {
            headers: {
                'Content-Type': 'application/json',
            },
            cache: 'no-store'
        });

        const data = await res.json();

        if (!res.ok) {
            return NextResponse.json(data, { status: res.status });
        }

        return NextResponse.json(data);
    } catch (error: any) {
        console.error('Error fetching vouchers proxy:', error);
        return NextResponse.json(
            { error: error.message || 'Internal Server Error' },
            { status: 500 }
        );
    }
}
