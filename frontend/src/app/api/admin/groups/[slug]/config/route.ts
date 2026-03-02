import { NextRequest, NextResponse } from 'next/server';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;

    try {
        const body = await req.json();
        const { config, groupId } = body;

        // Persist to backend
        // We can use groupId or slug. The backend route is POST /groups/:id/config
        const targetId = groupId || slug;

        const res = await fetch(`${BACKEND_URL}/groups/${targetId}/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(config) // backend expects the config object directly
        });

        if (!res.ok) {
            const error = await res.json();
            return NextResponse.json({ error: error.message || 'Error updating config' }, { status: res.status });
        }

        return NextResponse.json({ success: true, message: 'Configuración actualizada exitosamente' });

    } catch (error) {
        console.error('Error updating config:', error);
        return NextResponse.json({ error: 'Error updating config' }, { status: 500 });
    }
}
