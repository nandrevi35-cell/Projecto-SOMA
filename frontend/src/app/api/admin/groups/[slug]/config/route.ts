import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;

    try {
        const body = await req.json();
        const { config, groupId } = body;
        const targetId = groupId || slug;

        const res = await backendFetch(`/groups/${targetId}/config`, {
            method: 'POST',
            body: JSON.stringify(config), // backend expects the config object directly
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
