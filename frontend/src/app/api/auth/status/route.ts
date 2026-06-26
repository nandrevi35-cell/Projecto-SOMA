import { NextRequest, NextResponse } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(request: NextRequest) {
    const { searchParams } = new URL(request.url);
    const cedula = searchParams.get('cedula');

    if (!cedula) {
        return NextResponse.json({ success: false, message: 'Cédula requerida' }, { status: 400 });
    }

    return proxyToBackend(`/auth/check-status/${cedula}`);
}
