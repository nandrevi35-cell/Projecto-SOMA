import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mobileGateway } from './mobileGateway';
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
    fetchMock.mockResolvedValueOnce(Response.json({ active: true })).mockResolvedValueOnce(Response.json([{ ...group, secret: 'private' }]));
    expect(await (await mobileGateway(request('groups'), ['groups'])).json()).toEqual([{ id: 'group-1', slug: 'group', name: 'Grupo', cycleYear: 2026, memberCount: 1 }]);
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
    expect(body.user).toEqual({ id: 'member-1', name: 'Vera - Ana', firstName: 'Ana' });
    expect(body).not.toHaveProperty('recovery_token');
    expect(fetchMock.mock.calls[0][2]).toBe('');
  });
});
