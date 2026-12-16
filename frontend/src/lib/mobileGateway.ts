import { backendFetch } from './backendFetch';
import { buildLoanViews, computeKpis, enrichAll, type RawCharge } from './memberFinance';
import { buildMemberGroupView } from './mobileMemberView';
import type { MemberCloseout } from './memberCloseout';
import { formatMemberName, type MemberNameParts } from './memberName';
import { bodyErrorResponse, readJsonLimited } from './requestBody';

class UpstreamError extends Error {
  constructor(public status: number, public data: unknown) { super('Mobile upstream failed'); }
}

type Member = MemberNameParts & { id: string; status: string };
type Group = { id: string; name: string; slug: string; cycle_year: number; member_count: number; failed_months_limit?: number; members?: Member[]; modules_config?: Record<string, unknown> };

function groupLabel(group: Group) {
  return { id: group.id, name: group.name, slug: group.slug, cycleYear: group.cycle_year, memberCount: group.member_count };
}

// Every protected call is verified by Nest's JWT and single-session guards.
// Token claims only choose a route; they never grant access in this gateway.
export async function mobileGateway(request: Request, parts: string[]): Promise<Response> {
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  const path = parts.join('/');
  const token = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get('authorization') || '')?.[1];
  async function upstream(route: string, options: RequestInit = {}, publicRoute = false) {
    const response = await backendFetch(route, { ...options, signal: AbortSignal.timeout(15000) }, publicRoute ? '' : token);
    const data = await response.json();
    if (!response.ok) throw new UpstreamError(response.status, data);
    return data;
  }
  try {
    if (request.method === 'POST' && path === 'auth/login') {
      let body: { identifier?: unknown; password?: unknown };
      try {
        body = ((await readJsonLimited(request)) ?? {}) as typeof body;
      } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return json(await response.json(), response.status);
        throw error;
      }
      if (typeof body.identifier !== 'string' || typeof body.password !== 'string' || !body.identifier.trim() || !body.password || body.identifier.length > 100 || body.password.length > 256) {
        return json({ message: 'Ingresa tu identificación y contraseña.' }, 400);
      }
      const data = await upstream('/auth/login', { method: 'POST', body: JSON.stringify({ identifier: body.identifier.trim(), password: body.password }) }, true);
      const claims = JSON.parse(Buffer.from(data.token.split('.')[1], 'base64url').toString());
      return json({ token: data.token, role: data.role, sessionId: claims.sid, expiresAt: claims.exp * 1000, user: { id: claims.sub, name: data.user ? formatMemberName({ ...data.user, last_name: data.user.second_name }) : 'Administración SOMA', firstName: typeof data.user?.first_name === 'string' ? data.user.first_name : '' } });
    }
    // Nuevo acceso (docs/activacion-de-cuentas.md): la primera vez la contraseña es la cédula y
    // el login responde ACTIVATION_REQUIRED; la app pide aquí la contraseña nueva y vuelve a entrar.
    if (request.method === 'POST' && path === 'auth/change-password') {
      let body: { cedula?: unknown; currentPassword?: unknown; newPassword?: unknown };
      try {
        body = ((await readJsonLimited(request)) ?? {}) as typeof body;
      } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return json(await response.json(), response.status);
        throw error;
      }
      const { cedula, currentPassword, newPassword } = body;
      if (typeof cedula !== 'string' || typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !/^\d{10}$/.test(cedula) || !currentPassword || currentPassword.length > 200 || newPassword.length < 8 || newPassword.length > 200) {
        return json({ message: 'Revisa tu cédula y tu contraseña nueva (mínimo 8 caracteres).' }, 400);
      }
      return json(await upstream('/auth/change-password', { method: 'POST', body: JSON.stringify({ cedula, currentPassword, newPassword }) }, true));
    }
    if (!token) return json({ message: 'Inicia sesión para continuar.' }, 401);
    await upstream('/auth/session');
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    if (request.method === 'GET' && path === 'auth/session') return json({ active: true });
    if (request.method === 'POST' && path === 'auth/logout') return json(await upstream('/auth/logout', { method: 'POST' }));
    if (request.method !== 'GET') return json({ message: 'Operación no disponible.' }, 405);
    if (path === 'personal') {
      const month = new URL(request.url).searchParams.get('month');
      return json(await upstream(`/personal-management/me${month ? `?month=${encodeURIComponent(month)}` : ''}`));
    }
    if (path === 'groups') {
      const groups: Group[] = await upstream(claims.role === 'admin' ? '/groups' : `/groups/user/${encodeURIComponent(claims.sub)}`);
      return json(groups.map(groupLabel));
    }
    // Pantallas nativas del socio: todo calculado aquí, el teléfono solo dibuja (mobileMemberView.ts).
    if (parts.length === 3 && parts[0] === 'member' && parts[1] === 'groups' && /^[a-zA-Z0-9-]{1,120}$/.test(parts[2])) {
      if (claims.role !== 'user') return json({ message: 'Solo para socios.' }, 403);
      const slug = parts[2];
      const group: Group = await upstream(`/groups/${encodeURIComponent(slug)}/member-view`);
      const [raw, loans, time, closeout] = await Promise.all([
        upstream(`/charges/user/${encodeURIComponent(claims.sub)}/group/${encodeURIComponent(group.id)}`),
        upstream(`/loans/user/${encodeURIComponent(claims.sub)}/group/${encodeURIComponent(group.id)}`),
        upstream('/time'),
        upstream(`/charges/closeout/mine/group/${encodeURIComponent(slug)}`).catch(() => null),
      ]);
      return json(buildMemberGroupView({
        group: groupLabel(group),
        config: group.modules_config || {},
        failedMonthsLimit: Number(group.failed_months_limit) || 0,
        raw: raw as RawCharge[],
        loans,
        now: new Date(time.systemTime),
        roster: (group.members || []).map(member => ({ id: member.id, name: formatMemberName(member), status: member.status })),
        closeout: closeout as MemberCloseout | null,
      }));
    }
    if (parts.length === 2 && parts[0] === 'groups' && /^[a-zA-Z0-9-]{1,120}$/.test(parts[1])) {
      const group: Group = await upstream(`/groups/${encodeURIComponent(parts[1])}/member-view`);
      const requestedMember = new URL(request.url).searchParams.get('member');
      if (requestedMember && claims.role !== 'admin' && requestedMember !== claims.sub) return json({ message: 'No puedes consultar los registros de otra persona.' }, 403);
      const memberId = claims.role === 'admin' ? requestedMember : claims.sub;
      if (!memberId) return json({ group: groupLabel(group), members: (group.members || []).map(member => ({ id: member.id, name: formatMemberName(member), status: member.status })) });
      const member = group.members?.find(member => member.id === memberId);
      if (!member) return json({ message: 'El socio no pertenece a este grupo.' }, 403);
      const [raw, loans, time] = await Promise.all([
        upstream(`/charges/user/${encodeURIComponent(memberId)}/group/${encodeURIComponent(group.id)}`),
        upstream(`/loans/user/${encodeURIComponent(memberId)}/group/${encodeURIComponent(group.id)}`),
        upstream('/time'),
      ]);
      const now = new Date(time.systemTime);
      const charges = enrichAll(raw as RawCharge[], group.modules_config || {}, now, loans);
      return json({ group: groupLabel(group), member: { id: member.id, name: formatMemberName(member), status: member.status }, asOf: now.toISOString(), kpis: computeKpis(charges, now), charges, loans: buildLoanViews(loans, charges) });
    }
    return json({ message: 'Ruta no disponible.' }, 404);
  } catch (error) {
    if (error instanceof UpstreamError) return json(error.data, error.status);
    return json({ message: 'No se pudo consultar SOMA. Intenta nuevamente.' }, 502);
  }
}
