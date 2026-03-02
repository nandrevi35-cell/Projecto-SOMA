import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const cedula = searchParams.get('cedula');

        if (!cedula) {
            return NextResponse.json({ success: false, message: 'Cédula requerida' }, { status: 400 });
        }

        // Forward request to backend
        const response = await fetch(`http://localhost:5000/auth/check-status/${cedula}`);
        const data = await response.json();

        return NextResponse.json(data, { status: response.status });
    } catch (error) {
        console.error('API status route error:', error);
        return NextResponse.json(
            { success: false, message: 'Error connecting to backend' },
            { status: 500 }
        );
    }
}
