import { NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

// No usa proxyToBackend porque esa variante asume un body JSON -- acá el backend
// devuelve la imagen cruda (StreamableFile), hay que pasar el body y el content-type
// tal cual vienen.
export async function GET(_request: Request, { params }: { params: Promise<{ intakeId: string }> }) {
    const { intakeId } = await params;
    try {
        const res = await backendFetch(`/receipt-review/${intakeId}/image`, { cache: 'no-store' });
        if (!res.ok) {
            return NextResponse.json({ error: 'No se pudo obtener la imagen' }, { status: res.status });
        }
        const contentType = res.headers.get('content-type') || 'application/octet-stream';
        // El backend solo devuelve tipos de imagen conocidos; igual se impide que el navegador
        // lo interprete como otra cosa si alguien abre la URL directamente.
        return new NextResponse(res.body, {
            headers: {
                'Content-Type': contentType,
                'Content-Disposition': 'inline',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
            },
        });
    } catch (error) {
        console.error(`[receipt-review image proxy] falló para ${intakeId}:`, error);
        return NextResponse.json({ error: 'Error de conexión con el backend' }, { status: 502 });
    }
}
