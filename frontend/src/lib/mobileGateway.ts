import { backendFetch } from './backendFetch';
import { buildLoanViews, computeKpis, enrichAll, type RawCharge } from './memberFinance';
import { buildMemberGroupView } from './mobileMemberView';
import { buildMobileAccountStatement, buildMobileCash, buildMobileFlows, buildMobilePersonalOverview, buildMobilePersonalStatement, buildMobileSomaFund } from './mobilePersonalView';
import { ecuadorToday } from '@/components/admin/personal/format';
import type { MemberCloseout } from './memberCloseout';
import { formatMemberName, type MemberNameParts } from './memberName';
import { buildCashView, type CashMember } from './mobileCashView';
import { buildReceiptsView, type ReceiptRowInput } from './mobileReceiptsView';
import { bodyErrorResponse, readJsonLimited } from './requestBody';
import { backendProfilePath } from './profileProxy';
import { withMobileProfileView } from './profile';

class UpstreamError extends Error {
  constructor(public status: number, public data: unknown) { super('Mobile upstream failed'); }
}

type Member = MemberNameParts & { id: string; status: string };
type Group = { id: string; name: string; slug: string; cycle_year: number; member_count: number; can_manage?: boolean; failed_months_limit?: number; members?: Member[]; modules_config?: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERSONAL_WRITES: { method: string; shape: (string | null)[] }[] = [
  { method: 'POST', shape: ['transactions'] },
  { method: 'POST', shape: ['obligations'] },
  { method: 'POST', shape: ['obligations', null, 'confirm'] },
  { method: 'POST', shape: ['obligations', null, 'postpone'] },
  { method: 'POST', shape: ['obligations', null, 'deactivate'] },
  { method: 'POST', shape: ['plans'] },
  { method: 'PUT', shape: ['plans', null] },
  { method: 'POST', shape: ['plans', null, 'complete'] },
  { method: 'POST', shape: ['plans', null, 'cancel'] },
  { method: 'POST', shape: ['goals'] },
  { method: 'PUT', shape: ['goals', null] },
  { method: 'POST', shape: ['goals', null, 'movements'] },
  { method: 'POST', shape: ['goals', null, 'archive'] },
  { method: 'POST', shape: ['loans'] },
  { method: 'POST', shape: ['loans', null, 'payments'] },
  { method: 'POST', shape: ['loans', null, 'postpone'] },
  // Grupos que administra y suma al total bajo gestión.
  { method: 'POST', shape: ['groups'] },
  { method: 'POST', shape: ['groups', null, 'unlink'] },
  // Efectivo (docs/efectivo.md): activarlo o quitarlo, y retirar/depositar.
  { method: 'PUT', shape: ['cash'] },
  { method: 'POST', shape: ['cash', 'transfers'] },
];

/**
 * Ruta del backend para una escritura de «Mis finanzas» desde la app, o null si no está en la
 * lista. `null` en la forma = un id (UUID). Siempre `/personal-management/me/...`.
 */
export function personalWriteRoute(method: string, parts: string[]): string | null {
  const match = PERSONAL_WRITES.some(({ method: allowed, shape }) =>
    allowed === method && shape.length === parts.length && shape.every((piece, i) => (piece === null ? UUID.test(parts[i]) : piece === parts[i])));
  return match ? `/personal-management/me/${parts.join('/')}` : null;
}

/** La sesión que la app guarda, a partir de la respuesta del ingreso de Nest (contraseña,
 * código de vinculación o huella/PIN: las tres responden igual). */
function appSession(data: { token: string; role: string; user?: Record<string, unknown> }) {
  const claims = JSON.parse(Buffer.from(data.token.split('.')[1], 'base64url').toString());
  const user = data.user as (MemberNameParts & { first_name?: unknown; second_name?: string | null; nickname?: unknown; avatar?: unknown }) | undefined;
  // Perfil (docs/perfil.md): el saludo usa el apodo si lo hay; el nombre completo, el real.
  const nickname = typeof user?.nickname === 'string' && user.nickname.trim() ? user.nickname.trim() : null;
  return {
    token: data.token,
    role: data.role,
    sessionId: claims.sid,
    expiresAt: claims.exp * 1000,
    user: {
      id: claims.sub,
      name: user ? formatMemberName({ ...user, last_name: user.second_name }) : 'Administración SOMA',
      firstName: nickname ?? (typeof user?.first_name === 'string' ? user.first_name : ''),
      nickname,
      avatar: typeof user?.avatar === 'string' && user.avatar ? user.avatar : null,
    },
  };
}

/**
 * Vincular la app (docs/vincular-cuenta.md): rutas públicas y los únicos campos que pasan al
 * backend (que además valida cada cuerpo con su DTO).
 */
const DEVICE_LINK_PUBLIC: Record<string, { route: string; fields: string[]; session: boolean }> = {
  'auth/device-link/start': { route: '/auth/device-link/start', fields: ['identifier', 'password', 'deviceId', 'deviceName'], session: false },
  'auth/device-link/verify': { route: '/auth/device-link/verify', fields: ['challengeId', 'code', 'deviceId', 'deviceName'], session: true },
  'auth/device-login': { route: '/auth/device-login', fields: ['linkId', 'secret', 'pin'], session: true },
  'auth/device-link/revoke': { route: '/auth/device-link/revoke', fields: ['linkId', 'secret'], session: false },
  // Contraseña olvidada: código por WhatsApp (docs/activacion-de-cuentas.md), como /recuperar.
  'auth/recover-request': { route: '/auth/recover-request', fields: ['cedula'], session: false },
  'auth/recover-verify': { route: '/auth/recover-verify', fields: ['cedula', 'otp', 'newPassword'], session: false },
};

export function pickFields(body: Record<string, unknown>, fields: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of fields) {
    const value = body[field];
    if (typeof value === 'string' && value.length <= 256) out[field] = value;
  }
  return out;
}

function groupLabel(group: Group) {
  // canManage: el socio administra este grupo (docs/admin-de-grupo.md) y la app le muestra «Administrar grupo».
  return { id: group.id, name: group.name, slug: group.slug, cycleYear: group.cycle_year, memberCount: group.member_count, canManage: group.can_manage === true };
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
      return json(appSession(data));
    }
    if (request.method === 'POST' && DEVICE_LINK_PUBLIC[path]) {
      const target = DEVICE_LINK_PUBLIC[path];
      let body: unknown;
      try {
        body = (await readJsonLimited(request)) ?? {};
      } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return json(await response.json(), response.status);
        throw error;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ message: 'Solicitud inválida.' }, 400);
      const data = await upstream(target.route, { method: 'POST', body: JSON.stringify(pickFields(body as Record<string, unknown>, target.fields)) }, true);
      if (!target.session) return json(data);
      return json({ ...appSession(data), ...(data.link ? { link: { id: data.link.id, secret: data.link.secret } } : {}) });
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
    // Elegir huella, PIN o nada para el celular recién vinculado (con la sesión abierta).
    if (request.method === 'POST' && path === 'auth/device-link/unlock') {
      let body: unknown;
      try {
        body = (await readJsonLimited(request)) ?? {};
      } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return json(await response.json(), response.status);
        throw error;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ message: 'Solicitud inválida.' }, 400);
      const fields = pickFields(body as Record<string, unknown>, ['linkId', 'secret', 'method', 'pin']);
      return json(await upstream('/auth/device-link/unlock', { method: 'POST', body: JSON.stringify(fields) }));
    }
    // «Mis finanzas» desde la app (docs/app-nativa.md): las mismas escrituras que la web del
    // socio (/api/user/personal), solo las de la lista y siempre sobre la gestión del propio
    // socio (`me`, que el backend resuelve con la sesión). El backend valida cada cuerpo.
    if (request.method !== 'GET' && parts[0] === 'personal') {
      const route = personalWriteRoute(request.method, parts.slice(1));
      if (!route) return json({ message: 'Operación no disponible.' }, 404);
      if (claims.role !== 'user') return json({ message: 'Solo para socios.' }, 403);
      let body: unknown;
      try {
        body = (await readJsonLimited(request)) ?? {};
      } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return json(await response.json(), response.status);
        throw error;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ message: 'Datos no válidos.' }, 400);
      return json(await upstream(route, { method: request.method, body: JSON.stringify(body) }));
    }
    // Perfil del socio (docs/perfil.md): las mismas rutas que /api/user/profile, solo las de la
    // lista y siempre sobre el propio socio (`me`, que el backend resuelve con la sesión).
    if (parts[0] === 'profile') {
      const route = backendProfilePath(parts.slice(1), request.method);
      if (!route) return json({ message: 'Operación no disponible.' }, 404);
      if (claims.role !== 'user') return json({ message: 'Solo para socios.' }, 403);
      if (request.method === 'GET' || request.method === 'DELETE') return json(withMobileProfileView(await upstream(route, { method: request.method })));
      let body: unknown;
      try {
        body = (await readJsonLimited(request)) ?? {};
      } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return json(await response.json(), response.status);
        throw error;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ message: 'Datos no válidos.' }, 400);
      return json(withMobileProfileView(await upstream(route, { method: request.method, body: JSON.stringify(body) })));
    }
    // Comprobantes de WhatsApp nativos (docs/app-nativa.md → «Comprobantes nativos»): solo el
    // administrador de SOMA, como «Revisar Pagos» (el backend también lo exige).
    if (parts[0] === 'manage' && parts[1] === 'receipts') {
      if (claims.role !== 'admin') return json({ message: 'Solo para la administración de SOMA.' }, 403);
      if (request.method === 'GET' && parts.length === 2) {
        const [rows, groups] = await Promise.all([upstream('/receipt-review/pending?limit=100'), upstream('/groups')]);
        return json(buildReceiptsView(rows as ReceiptRowInput[], groups as Group[]));
      }
      const intake = parts[2];
      if (parts.length !== 4 || !intake || !UUID.test(intake)) return json({ message: 'Ruta no disponible.' }, 404);
      if (request.method === 'GET' && parts[3] === 'image') {
        const response = await backendFetch(`/receipt-review/${intake}/image`, { signal: AbortSignal.timeout(15000) }, token);
        if (!response.ok) return json({ message: 'No se pudo abrir la imagen.' }, response.status);
        const type = response.headers.get('content-type') || '';
        if (!/^image\/(jpeg|png|webp|gif)$/.test(type.split(';')[0].trim())) return json({ message: 'El comprobante no es una imagen.' }, 415);
        return new Response(response.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
      }
      if (request.method === 'POST' && parts[3] === 'retry') {
        return json(await upstream(`/receipt-review/${intake}/retry-processing`, { method: 'POST' }));
      }
      if (request.method === 'POST' && parts[3] === 'dismiss') {
        let body: { reason?: unknown };
        try {
          body = ((await readJsonLimited(request)) ?? {}) as typeof body;
        } catch (error) {
          const response = bodyErrorResponse(error);
          if (response) return json(await response.json(), response.status);
          throw error;
        }
        const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 255) : '';
        return json(await upstream(`/receipt-review/${intake}/dismiss`, { method: 'PATCH', body: JSON.stringify(reason ? { reason } : {}) }));
      }
      return json({ message: 'Operación no disponible.' }, 404);
    }
    if (request.method !== 'GET') return json({ message: 'Operación no disponible.' }, 405);
    if (path === 'personal') {
      const month = new URL(request.url).searchParams.get('month');
      const dashboard = await upstream(`/personal-management/me${month && /^\d{4}-\d{2}$/.test(month) ? `?month=${month}` : ''}`);
      return json({
        ...dashboard,
        statement_view: buildMobilePersonalStatement(Array.isArray(dashboard.transactions) ? dashboard.transactions : []),
        overview_view: buildMobilePersonalOverview(dashboard, ecuadorToday()),
        soma_fund_view: buildMobileSomaFund(dashboard),
        account_view: buildMobileAccountStatement(dashboard),
        flows_view: buildMobileFlows(Array.isArray(dashboard.transactions) ? dashboard.transactions : []),
        cash_view: buildMobileCash(dashboard),
      });
    }
    if (path === 'personal/groups') return json(await upstream('/personal-management/me/groups'));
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
    // Caja nativa de la gestión (docs/app-nativa.md → «Caja nativa»): el administrador de SOMA o el
    // socio que administra ESE grupo. Quién entra lo decide el backend (@GroupAdmin en /groups/:id,
    // /charges/group y /loans/group); aquí solo se calcula, con las funciones del panel del socio.
    if (parts[0] === 'manage' && parts[1] === 'groups' && /^[a-zA-Z0-9-]{1,120}$/.test(parts[2] ?? '')
        && ((parts.length === 4 && parts[3] === 'cash') || (parts.length === 5 && parts[3] === 'members' && UUID.test(parts[4])))) {
      const group: Group & { members?: CashMember[] } = await upstream(`/groups/${encodeURIComponent(parts[2])}`);
      if (!group?.id) return json({ message: 'Grupo no encontrado.' }, 404);
      const [raw, loans, time] = await Promise.all([
        upstream(`/charges/group/${encodeURIComponent(group.id)}`),
        upstream(`/loans/group/${encodeURIComponent(group.id)}`),
        upstream('/time'),
      ]);
      const now = new Date(time.systemTime);
      const info = { id: group.id, name: group.name, slug: group.slug, cycleYear: group.cycle_year };
      if (parts[3] === 'cash') {
        return json(buildCashView({ group: info, config: group.modules_config || {}, members: group.members || [], charges: raw as RawCharge[], loans, now }));
      }
      const member = (group.members || []).find(m => m.id === parts[4]);
      if (!member) return json({ message: 'El socio no pertenece a este grupo.' }, 404);
      const own = (rows: Array<{ user_id?: string }>) => rows.filter(row => row.user_id === member.id);
      return json({
        member: { id: member.id, name: formatMemberName(member), status: member.status || 'active' },
        view: buildMemberGroupView({
          group: { ...info, memberCount: group.member_count },
          config: group.modules_config || {},
          failedMonthsLimit: Number(group.failed_months_limit) || 0,
          raw: own(raw) as RawCharge[],
          loans: own(loans),
          now,
          roster: [],
          closeout: null,
        }),
      });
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
