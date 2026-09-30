import { backendFetch } from '@/lib/backendFetch';

export async function GET(_request: Request, context: { params: Promise<{ path?: string[] }> }) {
  const parts = (await context.params).path || [];
  if (parts.length > 1 || (parts.length === 1 && !/^[a-f0-9]{64}$/.test(parts[0]))) return Response.json({ message: 'Versión no encontrada' }, { status: 404 });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await backendFetch(`/mobile-release/android${parts[0] ? `/${parts[0]}` : ''}`, { signal: controller.signal }, '');
    // Limit the wait for response headers, not the duration of a slow APK download.
    clearTimeout(timeout);
    const headers = new Headers();
    for (const name of ['content-type', 'content-length', 'content-disposition', 'cache-control', 'x-content-type-options']) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(response.body, { status: response.status, headers });
  } catch { return Response.json({ message: 'No se pudo descargar la aplicación.' }, { status: 502 }); }
  finally { clearTimeout(timeout); }
}
