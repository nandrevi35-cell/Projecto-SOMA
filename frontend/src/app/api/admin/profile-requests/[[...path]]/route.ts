import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';
import { backendProfileAdminPath } from '@/lib/profileProxy';

// Perfil del socio (docs/perfil.md): lista cerrada de rutas, ver lib/profileProxy.ts.
async function forward(request: NextRequest, params: Promise<{ path?: string[] }>, method: string) {
  const { path } = await params;
  const target = backendProfileAdminPath(path, method, new URL(request.url).search);
  if (!target) return Response.json({ message: 'Ruta inválida' }, { status: 400 });
  const body = method === 'GET' || method === 'DELETE' ? undefined : await request.text();
  return proxyToBackend(target, { method, body: body || undefined, cache: 'no-store' });
}

type Ctx = { params: Promise<{ path?: string[] }> };
export const GET = (request: NextRequest, { params }: Ctx) => forward(request, params, 'GET');
export const POST = (request: NextRequest, { params }: Ctx) => forward(request, params, 'POST');
export const PUT = (request: NextRequest, { params }: Ctx) => forward(request, params, 'PUT');
export const DELETE = (request: NextRequest, { params }: Ctx) => forward(request, params, 'DELETE');
