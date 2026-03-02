import { NextResponse } from 'next/server';

export async function GET() {
    try {
        // In a real app, you would check for Admin session/token here
        const res = await fetch('http://localhost:5000/auth/admin/pending', {
            cache: 'no-store'
        });

        const data = await res.json();
        return NextResponse.json(data);
    } catch (error) {
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
