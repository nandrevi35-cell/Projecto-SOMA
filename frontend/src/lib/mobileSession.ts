import { NextResponse } from 'next/server';
import { backendFetch } from './backendFetch';
import { sessionCookieOptions } from './sessionCookie';

export function managementTarget(value: string): boolean {
  return (
    /^\/admin(?:\?mobileAction=clock)?$/.test(value) ||
    /^\/admin\/(groups|personal|receipt-review)$/.test(value) ||
    value === '/admin/groups?view=manage' ||
    /^\/admin\/personal\/[a-zA-Z0-9-]{1,120}$/.test(value) ||
    /^\/admin\/groups\/[a-zA-Z0-9-]{1,120}(?:\?tab=(overview|pagos|reportes|config))?$/.test(
      value,
    )
  );
}

// Panel web del socio que la app Android abre dentro de su WebView (desde 0.4.0).
export function memberTarget(value: string): boolean {
  return (
    value === '/dashboard' ||
    value === '/dashboard/personal' ||
    /^\/groups\/[a-zA-Z0-9-]{1,120}(?:\/(pagos|prestamo|miembros))?$/.test(value)
  );
}

// Reuses a verified active native session; never issues a second login/session.
export async function mobileSession(request: Request): Promise<Response> {
  const headers = {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  };
  const fail = (message: string, status: number) =>
    Response.json({ message }, { status, headers });
  // Native WebView POSTs can have an opaque origin. Authentication below
  // requires an explicit active bearer token and never uses browser cookies.
  const origin = request.headers.get('origin');
  if (
    origin &&
    origin !== 'null' &&
    origin !== new URL(request.url).origin &&
    origin !== 'https://bancasoma.online'
  )
    return fail('Origen no autorizado.', 403);
  if (origin !== 'null' && request.headers.get('sec-fetch-site') === 'cross-site')
    return fail('Origen no autorizado.', 403);
  try {
    const raw = await request.text();
    if (raw.length > 8192) return fail('Solicitud no válida.', 400);
    const body = new URLSearchParams(raw);
    const token = body.get('token') || '';
    const requested = body.get('target') || '';
    if (
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) ||
      (requested && !managementTarget(requested) && !memberTarget(requested))
    )
      return fail('Solicitud no válida.', 400);
    const verified = await backendFetch(
      '/auth/session',
      { signal: AbortSignal.timeout(15000) },
      token,
    );
    if (!verified.ok)
      return fail(
        'Tu sesión terminó. Vuelve a ingresar.',
        verified.status === 401 ? 401 : 502,
      );
    const active = await verified.json();
    const claims = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url').toString(),
    );
    // Each role opens only its own panel: a member token never reaches /admin.
    const admin = claims.role === 'admin';
    if (!admin && claims.role !== 'user')
      return fail('Acceso no autorizado.', 403);
    const target = requested || (admin ? '/admin/groups' : '/dashboard');
    if (admin ? !managementTarget(target) : !memberTarget(target))
      return fail(admin ? 'Ruta no disponible.' : 'Acceso exclusivo de administración.', 403);
    if (
      !claims.sub ||
      !claims.sid ||
      active.sessionId !== claims.sid ||
      !Number.isFinite(claims.exp) ||
      claims.exp * 1000 <= Date.now()
    )
      return fail('Tu sesión terminó.', 401);
    const response = new NextResponse(null, {
      status: 303,
      headers: { ...headers, Location: target },
    });
    const options = {
      ...sessionCookieOptions(),
      maxAge: Math.min(86400, Math.floor(claims.exp - Date.now() / 1000)),
    };
    response.cookies.set(
      'soma_session',
      JSON.stringify({
        role: claims.role,
        id: claims.sub,
        name: admin ? 'Administración SOMA' : '',
        token,
        sessionId: claims.sid,
      }),
      options,
    );
    response.cookies.set('soma_mobile_shell', '1', options);
    return response;
  } catch {
    return fail('No se pudo abrir la gestión. Intenta nuevamente.', 502);
  }
}
