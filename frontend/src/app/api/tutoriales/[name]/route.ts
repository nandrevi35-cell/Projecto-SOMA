import { backendFetch } from '@/lib/backendFetch';

/**
 * Videos tutoriales (backend `GET /tutorials/:name`, archivos en el volumen del servidor).
 * Reenvía `Range`: los reproductores del celular piden el video por partes (206).
 */
export async function GET(request: Request, context: { params: Promise<{ name: string }> }) {
    const { name } = await context.params;
    // `prestamo.mp4` (video) o `prestamo.jpg` (su portada).
    if (!/^[a-z]{1,20}\.(mp4|jpg)$/.test(name)) return Response.json({ message: 'Video no encontrado' }, { status: 404 });
    const range = request.headers.get('range');
    try {
        const response = await backendFetch(`/tutorials/${name}`, { headers: range ? { Range: range } : {} }, '');
        const headers = new Headers();
        for (const header of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'x-content-type-options']) {
            const value = response.headers.get(header);
            if (value) headers.set(header, value);
        }
        return new Response(response.body, { status: response.status, headers });
    } catch {
        return Response.json({ message: 'No se pudo cargar el video.' }, { status: 502 });
    }
}
