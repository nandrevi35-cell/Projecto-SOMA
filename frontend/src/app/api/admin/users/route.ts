import { NextResponse } from 'next/server';

export async function GET() {
    const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:5000';
    try {
        // In a real app, you would check for Admin session/token here
        const res = await fetch(`${BACKEND_URL}/auth/admin/users`, {
            cache: 'no-store'
        });

        if (!res.ok) {
            return NextResponse.json({ error: 'Failed to fetch users' }, { status: res.status });
        }

        const data = await res.json();
        return NextResponse.json(data);
    } catch (error) {
        console.error('Error fetching users:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
