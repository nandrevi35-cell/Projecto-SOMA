import { NextResponse } from 'next/server';
import { backendFetch } from './backendFetch';
import { sessionCookieOptions } from './sessionCookie';
import { groupAdminTarget, managementTarget, memberTarget } from './mobileTargets';

export { groupAdminTarget, managementTarget, memberTarget };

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
      (requested && !managementTarget(requested) && !memberTarget(requested) && !groupAdminTarget(requested))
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
    // A member reaches /admin only for a group they administer (docs/admin-de-grupo.md); the
    // backend's group-admin guard stays the authority, this only refuses the handoff early.
    const managedGroup = admin ? null : groupAdminTarget(target);
    if (admin ? !managementTarget(target) : !memberTarget(target) && !managedGroup)
      return fail(admin ? 'Ruta no disponible.' : 'Acceso exclusivo de administración.', 403);
    if (
      !claims.sub ||
      !claims.sid ||
      active.sessionId !== claims.sid ||
      !Number.isFinite(claims.exp) ||
      claims.exp * 1000 <= Date.now()
    )
      return fail('Tu sesión terminó.', 401);
    if (managedGroup) {
      const groups = await backendFetch(
        `/groups/user/${encodeURIComponent(claims.sub)}`,
        { signal: AbortSignal.timeout(15000) },
        token,
      );
      const list: { slug?: string; can_manage?: boolean }[] = groups.ok ? await groups.json() : [];
      if (!Array.isArray(list) || !list.some((group) => group.slug === managedGroup && group.can_manage === true))
        return fail('No administras este grupo.', 403);
    }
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
