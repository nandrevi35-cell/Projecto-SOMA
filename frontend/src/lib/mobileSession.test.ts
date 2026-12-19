import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backendFetch } from './backendFetch';
import { managementTarget, memberTarget, mobileSession } from './mobileSession';
vi.mock('./backendFetch', () => ({ backendFetch: vi.fn() }));
const upstream = vi.mocked(backendFetch);
const token = (role = 'admin', sid = 'session-1') =>
  `header.${Buffer.from(JSON.stringify({ sub: 'admin', role, sid, exp: 2000000000 })).toString('base64url')}.signature`;
const request = (target = '/admin/groups', jwt = token(), headers = {}) =>
  new Request('https://bancasoma.online/api/mobile-session', {
    method: 'POST',
    body: new URLSearchParams({ token: jwt, target }),
    headers,
  });
beforeEach(() => {
  upstream.mockReset();
  upstream.mockResolvedValue(
    Response.json({ active: true, sessionId: 'session-1' }),
  );
});
describe('native management session handoff', () => {
  it('reuses the active session and sets HttpOnly cookies without putting tokens in the URL', async () => {
    const response = await mobileSession(
      request('/admin/groups/soma-2026?tab=pagos'),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      '/admin/groups/soma-2026?tab=pagos',
    );
    const cookies = response.headers.get('set-cookie')!;
    expect(cookies).toContain('soma_session=');
    expect(cookies).toContain('HttpOnly');
    expect(cookies).toContain('SameSite=lax');
    expect(cookies).toContain('soma_mobile_shell=1');
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(upstream.mock.calls[0][0]).toBe('/auth/session');
    expect(upstream.mock.calls[0][2]).toBe(token());
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
  it('opens group administration from the native directory', async () => {
    const response = await mobileSession(request('/admin/groups?view=manage'));
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/admin/groups?view=manage');
  });
  it('accepts an opaque native origin only with a verified active token', async () => {
    expect((await mobileSession(request('/admin', token(), { origin: 'null', 'sec-fetch-site': 'cross-site' }))).status).toBe(303);
    upstream.mockResolvedValue(Response.json({}, { status: 401 }));
    const rejected = await mobileSession(request('/admin', token(), { origin: 'null', 'sec-fetch-site': 'cross-site' }));
    expect(rejected.status).toBe(401);
    expect(rejected.headers.get('set-cookie')).toBeNull();
  });
  it('rejects cross-origin form submissions before reading credentials', async () => {
    expect(
      (
        await mobileSession(
          request('/admin', token(), { origin: 'https://other.example' }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await mobileSession(
          request('/admin', token(), { 'sec-fetch-site': 'cross-site' }),
        )
      ).status,
    ).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });
  it.each([
    'https://bad.example',
    '//bad.example',
    '/admin/../api/auth/logout',
    '/admin?token=secret',
    '/admin/groups/g?tab=unknown',
    '/dashboard/../admin',
    '/groups/g/otra',
    '/groups/g?member=x',
  ])('rejects unapproved targets %s', async (target) => {
    expect((await mobileSession(request(target))).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
  it('requires Nest to validate the token before reading claims', async () => {
    upstream.mockResolvedValue(
      Response.json({ code: 'SESSION_REPLACED' }, { status: 401 }),
    );
    const response = await mobileSession(request());
    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('cannot promote a member token to administrator', async () => {
    expect((await mobileSession(request('/admin', token('user')))).status).toBe(
      403,
    );
  });
  it('opens the member panel for a member token', async () => {
    const response = await mobileSession(
      request('/groups/soma-2027/pagos', token('user')),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/groups/soma-2027/pagos');
    const cookies = response.headers.get('set-cookie')!;
    expect(cookies).toContain('soma_session=');
    expect(cookies).toContain('HttpOnly');
    expect(decodeURIComponent(cookies)).toContain('"role":"user"');
  });
  it('sends a member without target to their groups', async () => {
    const response = await mobileSession(request('', token('user')));
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/dashboard');
  });
  it('opens a managed group panel for a member who administers it', async () => {
    upstream
      .mockResolvedValueOnce(Response.json({ active: true, sessionId: 'session-1' }))
      .mockResolvedValueOnce(Response.json([{ slug: 'soma-2027', can_manage: true }]));
    const response = await mobileSession(request('/admin/groups/soma-2027?tab=pagos', token('user')));
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/admin/groups/soma-2027?tab=pagos');
    expect(decodeURIComponent(response.headers.get('set-cookie')!)).toContain('"role":"user"');
  });
  it('refuses a group panel to a member who does not administer it', async () => {
    upstream
      .mockResolvedValueOnce(Response.json({ active: true, sessionId: 'session-1' }))
      .mockResolvedValueOnce(Response.json([{ slug: 'soma-2027', can_manage: false }, { slug: 'otro', can_manage: true }]));
    const response = await mobileSession(request('/admin/groups/soma-2027', token('user')));
    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('never opens other admin screens to a group admin', async () => {
    for (const target of ['/admin/groups', '/admin', '/admin/personal', '/admin/receipt-review', '/admin/groups/soma-2027?tab=suspension'])
      expect((await mobileSession(request(target, token('user')))).status, target).not.toBe(303);
  });
  it('keeps administrators out of the member panel', async () => {
    expect((await mobileSession(request('/dashboard'))).status).toBe(403);
  });
  it('allows every member section', () => {
    for (const path of [
      '/dashboard',
      '/dashboard/personal',
      '/groups/soma-2027',
      '/groups/soma-2027/pagos',
      '/groups/soma-2027/prestamo',
      '/groups/soma-2027/miembros',
    ])
      expect(memberTarget(path)).toBe(true);
  });
  it('rejects a different session id even if the upstream responds successfully', async () => {
    expect(
      (await mobileSession(request('/admin', token('admin', 'other')))).status,
    ).toBe(401);
  });
  it('does not use a browser cookie when no native token is supplied', async () => {
    expect(
      (
        await mobileSession(
          request('/admin', '', { cookie: 'soma_session=other' }),
        )
      ).status,
    ).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
  it('does not turn a backend failure into a logged-in management page', async () => {
    upstream.mockRejectedValue(new Error('Offline'));
    const response = await mobileSession(request());
    expect(response.status).toBe(502);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('allows all primary management panels and the group selector', () => {
    for (const path of [
      '/admin',
      '/admin/groups',
      '/admin/personal',
      '/admin/receipt-review',
      '/admin?mobileAction=clock',
      '/admin/groups/group?tab=config',
    ])
      expect(managementTarget(path)).toBe(true);
  });
});
