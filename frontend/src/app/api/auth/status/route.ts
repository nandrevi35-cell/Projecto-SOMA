import { NextRequest, NextResponse } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(request: NextRequest) {
    const { searchParams } = new URL(request.url);
    const cedula = searchParams.get('cedula');

    // Solo 10 dígitos: el valor va dentro de la ruta del backend y antes se interpolaba
    // tal cual (`..%2Fhealth` llegaba a /auth/health).
    if (!cedula || !/^\d{10}$/.test(cedula)) {
        return NextResponse.json({ success: false, message: 'Cédula requerida' }, { status: 400 });
    }

    return proxyToBackend(`/auth/check-status/${encodeURIComponent(cedula)}`);
}
