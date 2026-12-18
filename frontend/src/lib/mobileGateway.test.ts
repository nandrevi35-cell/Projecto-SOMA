import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mobileGateway, personalWriteRoute } from './mobileGateway';
import { backendFetch } from './backendFetch';

vi.mock('./backendFetch', () => ({ backendFetch: vi.fn() }));
const fetchMock = vi.mocked(backendFetch);
const token = (sub = 'member-1', role = 'user') => `header.${Buffer.from(JSON.stringify({ sub, role, sid: 'session-1', exp: 2000000000 })).toString('base64url')}.signature`;
const request = (path: string, bearer = token()) => new Request(`https://bancasoma.online/api/mobile/${path}`, { headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} });
const group = { id: 'group-1', slug: 'group', name: 'Grupo', cycle_year: 2026, member_count: 1, members: [{ id: 'member-1', first_name: 'Ana', last_name: 'Vera', status: 'suspended' }], modules_config: {} };
beforeEach(() => fetchMock.mockReset());
describe('mobile gateway authorization and finance', () => {
  it('never falls back to browser cookies for missing native credentials', async () => {
    expect((await mobileGateway(request('groups', ''), ['groups'])).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('preserves replacement errors and stops every subsequent query', async () => {
    fetchMock.mockResolvedValue(Response.json({ code: 'SESSION_REPLACED' }, { status: 401 }));
    const result = await mobileGateway(request('groups'), ['groups']);
    expect(result.status).toBe(401);
    expect(await result.json()).toEqual({ code: 'SESSION_REPLACED' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('sanitizes group lists and forwards the explicit native token', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ active: true })).mockResolvedValueOnce(Response.json([{ ...group, secret: 'private' }, { ...group, id: 'group-2', slug: 'admin', can_manage: true }]));
    expect(await (await mobileGateway(request('groups'), ['groups'])).json()).toEqual([
      { id: 'group-1', slug: 'group', name: 'Grupo', cycleYear: 2026, memberCount: 1, canManage: false },
      { id: 'group-2', slug: 'admin', name: 'Grupo', cycleYear: 2026, memberCount: 1, canManage: true },
    ]);
    expect(fetchMock.mock.calls[1][0]).toBe('/groups/user/member-1');
    expect(fetchMock.mock.calls[1][2]).toBe(token());
  });
  it('rejects attempts to choose another member', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ active: true })).mockResolvedValueOnce(Response.json(group));
    const result = await mobileGateway(request('groups/group?member=other'), ['groups', 'group']);
    expect(result.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('returns existing financial calculations, suspension and the group cycle', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ active: true })).mockResolvedValueOnce(Response.json(group)).mockResolvedValueOnce(Response.json([{ id: 'charge-1', type: 'fee', amount: '20', paid_amount: '20', fine_amount: '0', status: 'paid', period: '2026-01', due_date: '2026-01-15' }])).mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.json({ systemTime: '2026-09-30T12:00:00Z' }));
    const body = await (await mobileGateway(request('groups/group'), ['groups', 'group'])).json();
    expect(body.kpis.ahorroTotal).toBe(20);
    expect(body.kpis.deudaPendiente).toBe(0);
    expect(body.member.status).toBe('suspended');
    expect(body.group.cycleYear).toBe(2026);
    expect(body.asOf).toBe('2026-09-30T12:00:00.000Z');
  });
  it('does not turn failed finance reads into zero balances', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ active: true })).mockResolvedValueOnce(Response.json(group)).mockResolvedValueOnce(Response.json({ message: 'Unavailable' }, { status: 503 })).mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.json({ systemTime: '2026-09-30T12:00:00Z' }));
    expect((await mobileGateway(request('groups/group'), ['groups', 'group'])).status).toBe(503);
  });
  it('cannot proxy arbitrary backend paths or mutations', async () => {
    fetchMock.mockImplementation(async () => Response.json({ active: true }));
    expect((await mobileGateway(request('users'), ['users'])).status).toBe(404);
    expect((await mobileGateway(new Request('https://bancasoma.online/api/mobile/groups', { method: 'POST', headers: { Authorization: `Bearer ${token()}` } }), ['groups'])).status).toBe(405);
    expect(fetchMock.mock.calls.every(call => call[0] === '/auth/session')).toBe(true);
  });
  it('returns only a safe account profile after login, without cookie authentication', async () => {
    fetchMock.mockResolvedValue(Response.json({ token: token(), role: 'user', user: { id: 'member-1', first_name: 'Ana', second_name: 'Vera', cedula: 'private', password: 'private', recovery_token: 'private' } }));
    const result = await mobileGateway(new Request('https://bancasoma.online/api/mobile/auth/login', { method: 'POST', body: JSON.stringify({ identifier: '123', password: 'pass' }) }), ['auth', 'login']);
    const body = await result.json();
    expect(body.user).toEqual({ id: 'member-1', name: 'Vera - Ana', firstName: 'Ana', nickname: null, avatar: null });
    expect(body).not.toHaveProperty('recovery_token');
    expect(fetchMock.mock.calls[0][2]).toBe('');
  });

  it('con apodo, la app saluda con él y el nombre completo sigue siendo el real (docs/perfil.md)', async () => {
    fetchMock.mockResolvedValue(Response.json({ token: token(), role: 'user', user: { id: 'member-1', first_name: 'Ana', second_name: 'Vera', nickname: ' Anita ', avatar: 'buho' } }));
    const result = await mobileGateway(new Request('https://bancasoma.online/api/mobile/auth/login', { method: 'POST', body: JSON.stringify({ identifier: '123', password: 'pass' }) }), ['auth', 'login']);
    expect((await result.json()).user).toEqual({ id: 'member-1', name: 'Vera - Ana', firstName: 'Anita', nickname: 'Anita', avatar: 'buho' });
  });

  it('el perfil solo por las rutas de la lista y solo para socios', async () => {
    fetchMock.mockImplementation(async (route: string) => Response.json(route === '/auth/session' ? { active: true } : { id: 'member-1', greetingName: 'Ana' }));
    const get = await mobileGateway(new Request('https://bancasoma.online/api/mobile/profile', { headers: { authorization: `Bearer ${token()}` } }), ['profile']);
    expect(get.status).toBe(200);
    expect(fetchMock.mock.calls.map((call) => call[0])).toContain('/profile/me');
    const bad = await mobileGateway(new Request('https://bancasoma.online/api/mobile/profile/requests/x', { method: 'POST', headers: { authorization: `Bearer ${token()}` }, body: '{}' }), ['profile', 'requests', 'x']);
    expect(bad.status).toBe(404);
  });
  it('builds the native member view on the server, scoped to the caller', async () => {
    const routes: Record<string, unknown> = {
      '/auth/session': { active: true },
      '/groups/group/member-view': { ...group, failed_months_limit: 3, modules_config: { fees: { enabled: true, amount: 20, paymentDayOfMonth: 15, fineType: 'fixed', fineAmount: 1 } } },
      '/charges/user/member-1/group/group-1': [
        { id: 'c1', type: 'fee', amount: '20', paid_amount: '20', fine_amount: '0', status: 'paid', period: '2026-01', due_date: '2026-01-15', paid_at: '2026-01-10' },
        { id: 'c2', type: 'fee', amount: '20', paid_amount: '0', fine_amount: '0', status: 'pending', period: '2026-09', due_date: '2026-09-15' },
      ],
      '/loans/user/member-1/group/group-1': [],
      '/time': { systemTime: '2026-09-30T12:00:00Z' },
    };
    fetchMock.mockImplementation(async (route) => routes[route as string] === undefined ? Response.json({ message: 'no' }, { status: 404 }) : Response.json(routes[route as string]));
    const response = await mobileGateway(request('member/groups/group'), ['member', 'groups', 'group']);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.savings.saved).toBe(20);
    expect(body.due.overdueCount).toBe(1);
    expect(body.due.overdueTotal).toBe(21);
    expect(body.due.groups[0].lines[0]).not.toHaveProperty('charge');
    expect(body.months).toHaveLength(12);
    expect(body.rules.map((r: { key: string }) => r.key)).toEqual(['fees', 'failedMonths']);
    expect(body.roster).toEqual([{ id: 'member-1', name: 'Vera - Ana', status: 'suspended' }]);
    expect(body.closeout).toBeNull();
    const calls = fetchMock.mock.calls.map(call => call[0]);
    expect(calls).toContain('/charges/user/member-1/group/group-1');
    expect(calls.every(route => !String(route).includes('member-2'))).toBe(true);
  });
  it('keeps the native member view for members only', async () => {
    fetchMock.mockImplementation(async () => Response.json({ active: true }));
    expect((await mobileGateway(request('member/groups/group', token('admin', 'admin')), ['member', 'groups', 'group'])).status).toBe(403);
  });
  it('changes the provisional password without a session and validates it first', async () => {
    const post = (body: unknown) => new Request('https://bancasoma.online/api/mobile/auth/change-password', { method: 'POST', body: JSON.stringify(body) });
    expect((await mobileGateway(post({ cedula: '123', currentPassword: 'x', newPassword: 'abcdefgh' }), ['auth', 'change-password'])).status).toBe(400);
    expect((await mobileGateway(post({ cedula: '1712345678', currentPassword: '1712345678', newPassword: 'corta' }), ['auth', 'change-password'])).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(Response.json({ success: true }));
    const ok = await mobileGateway(post({ cedula: '1712345678', currentPassword: '1712345678', newPassword: 'nueva-clave', extra: 'x' }), ['auth', 'change-password']);
    expect(ok.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe('/auth/change-password');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ cedula: '1712345678', currentPassword: '1712345678', newPassword: 'nueva-clave' });
    expect(fetchMock.mock.calls[0][2]).toBe('');
  });
});

describe('mobile gateway — Mis finanzas', () => {
  const id = '3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';
  const write = (path: string, body: unknown, method = 'POST', bearer = token()) =>
    new Request(`https://bancasoma.online/api/mobile/${path}`, { method, body: JSON.stringify(body), headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' } });
  it('only maps the listed writes, always to the caller\'s own (me) personal routes', () => {
    expect(personalWriteRoute('POST', ['transactions'])).toBe('/personal-management/me/transactions');
    expect(personalWriteRoute('POST', ['goals', id, 'movements'])).toBe(`/personal-management/me/goals/${id}/movements`);
    expect(personalWriteRoute('PUT', ['cash'])).toBe('/personal-management/me/cash');
    expect(personalWriteRoute('POST', ['cash', 'transfers'])).toBe('/personal-management/me/cash/transfers');
    expect(personalWriteRoute('POST', ['cash'])).toBeNull();
    expect(personalWriteRoute('PUT', ['plans', id])).toBe(`/personal-management/me/plans/${id}`);
    expect(personalWriteRoute('POST', ['remove'])).toBeNull();
    expect(personalWriteRoute('POST', ['profile'])).toBeNull();
    expect(personalWriteRoute('PUT', ['interest'])).toBeNull();
    expect(personalWriteRoute('POST', ['groups'])).toBe('/personal-management/me/groups');
    expect(personalWriteRoute('POST', ['groups', id, 'unlink'])).toBe(`/personal-management/me/groups/${id}/unlink`);
    expect(personalWriteRoute('DELETE', ['groups', id])).toBeNull();
    expect(personalWriteRoute('POST', ['goals', '..', 'movements'])).toBeNull();
    expect(personalWriteRoute('POST', ['goals', 'other-user', 'movements'])).toBeNull();
    expect(personalWriteRoute('DELETE', ['transactions'])).toBeNull();
  });
  it('forwards a member\'s movement with its body and the native token', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ active: true })).mockResolvedValueOnce(Response.json({ id: 'tx-1' }));
    const body = { kind: 'expense', description: 'Supermercado', amount: 12.5, occurredOn: '2026-12-16' };
    const result = await mobileGateway(write('personal/transactions', body), ['personal', 'transactions']);
    expect(result.status).toBe(200);
    expect(fetchMock.mock.calls[1][0]).toBe('/personal-management/me/transactions');
    expect(fetchMock.mock.calls[1][1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual(body);
    expect(fetchMock.mock.calls[1][2]).toBe(token());
  });
  it('refuses unlisted personal writes, the admin and non-object bodies', async () => {
    fetchMock.mockImplementation(async () => Response.json({ active: true }));
    expect((await mobileGateway(write('personal/remove', {}), ['personal', 'remove'])).status).toBe(404);
    expect((await mobileGateway(write('personal/transactions', {}, 'POST', token('admin', 'admin')), ['personal', 'transactions'])).status).toBe(403);
    expect((await mobileGateway(write('personal/transactions', [1, 2]), ['personal', 'transactions'])).status).toBe(400);
    expect(fetchMock.mock.calls.every(call => call[0] === '/auth/session')).toBe(true);
  });
  it('passes backend validation errors through', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ active: true })).mockResolvedValueOnce(Response.json({ message: 'No tienes saldo libre suficiente.' }, { status: 400 }));
    const result = await mobileGateway(write(`personal/goals/${id}/movements`, { kind: 'deposit', amount: 99999 }), ['personal', 'goals', id, 'movements']);
    expect(result.status).toBe(400);
    expect((await result.json()).message).toBe('No tienes saldo libre suficiente.');
  });
});

describe('mobile gateway — vincular la app', () => {
  const post = (path: string, body: unknown, bearer = '') => new Request(`https://bancasoma.online/api/mobile/${path}`, {
    method: 'POST', body: JSON.stringify(body), headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
  });
  const LINK = '9b1c3f6e-2d4a-4c8b-9f0e-1a2b3c4d5e6f';
  it('pide el código sin sesión y solo pasa los campos conocidos', async () => {
    fetchMock.mockResolvedValue(Response.json({ challengeId: 'c', phoneHint: '21', expiresAt: 'x', resendAfter: 60 }));
    const result = await mobileGateway(post('auth/device-link/start', { identifier: '1712345678', password: 'p', deviceId: LINK, deviceName: 'Redmi', role: 'admin' }), ['auth', 'device-link', 'start']);
    expect(await result.json()).toEqual({ challengeId: 'c', phoneHint: '21', expiresAt: 'x', resendAfter: 60 });
    expect(fetchMock.mock.calls[0][0]).toBe('/auth/device-link/start');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ identifier: '1712345678', password: 'p', deviceId: LINK, deviceName: 'Redmi' });
    expect(fetchMock.mock.calls[0][2]).toBe('');
  });
  it('al verificar el código devuelve la sesión de la app y el vínculo, sin datos privados', async () => {
    fetchMock.mockResolvedValue(Response.json({ token: token(), role: 'user', user: { first_name: 'Ana', second_name: 'Vera', cedula: 'private' }, link: { id: LINK, secret: 's'.repeat(43), method: 'password' } }));
    const body = await (await mobileGateway(post('auth/device-link/verify', { challengeId: LINK, code: '123456', deviceId: LINK }), ['auth', 'device-link', 'verify'])).json();
    expect(body).toMatchObject({ role: 'user', sessionId: 'session-1', user: { id: 'member-1', name: 'Vera - Ana', firstName: 'Ana' }, link: { id: LINK, secret: 's'.repeat(43) } });
    expect(JSON.stringify(body)).not.toContain('private');
  });
  it('pasa los errores del backend (PIN incorrecto, vínculo revocado) con su código', async () => {
    fetchMock.mockResolvedValue(Response.json({ code: 'PIN_INVALID', message: 'PIN incorrecto. Te quedan 4 intentos.', attemptsLeft: 4 }, { status: 400 }));
    const result = await mobileGateway(post('auth/device-login', { linkId: LINK, secret: 's'.repeat(43), pin: '000001' }), ['auth', 'device-login']);
    expect(result.status).toBe(400);
    expect(await result.json()).toMatchObject({ code: 'PIN_INVALID', attemptsLeft: 4 });
  });
  it('elegir huella o PIN exige la sesión', async () => {
    expect((await mobileGateway(post('auth/device-link/unlock', { linkId: LINK, secret: 's'.repeat(43), method: 'pin', pin: '482915' }), ['auth', 'device-link', 'unlock'])).status).toBe(401);
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(Response.json({ active: true })).mockResolvedValueOnce(Response.json({ success: true, method: 'pin' }));
    const ok = await mobileGateway(post('auth/device-link/unlock', { linkId: LINK, secret: 's'.repeat(43), method: 'pin', pin: '482915', subject: 'otro' }, token()), ['auth', 'device-link', 'unlock']);
    expect(await ok.json()).toEqual({ success: true, method: 'pin' });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ linkId: LINK, secret: 's'.repeat(43), method: 'pin', pin: '482915' });
    expect(fetchMock.mock.calls[1][2]).toBe(token());
  });
  it('recuperar contraseña: sin sesión y solo cédula, código y contraseña nueva', async () => {
    fetchMock.mockResolvedValue(Response.json({ success: true, message: 'Código enviado', phoneHint: '21' }));
    const sent = await mobileGateway(post('auth/recover-request', { cedula: '1712345678', telefono: '0999' }), ['auth', 'recover-request']);
    expect(await sent.json()).toEqual({ success: true, message: 'Código enviado', phoneHint: '21' });
    expect(fetchMock.mock.calls[0][0]).toBe('/auth/recover-request');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ cedula: '1712345678' });
    expect(fetchMock.mock.calls[0][2]).toBe('');
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json({ success: true }));
    await mobileGateway(post('auth/recover-verify', { cedula: '1712345678', otp: '123456', newPassword: 'clave-nueva-9', extra: 1 }), ['auth', 'recover-verify']);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ cedula: '1712345678', otp: '123456', newPassword: 'clave-nueva-9' });
  });
});
