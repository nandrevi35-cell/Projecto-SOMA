// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoLogoutProvider } from './AutoLogoutProvider';

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

const reply = (status: number, body: unknown) => ({ status, ok: status === 200, json: async () => body });
describe('session replacement notice', () => {
  beforeEach(() => {
    vi.useFakeTimers(); replace.mockReset();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      setItem: (key: string, value: string) => storage.set(key, value),
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    });
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('closes a replaced session on the next heartbeat and clears local identity', async () => {
    let checks = 0;
    const fetcher = vi.fn(async (url: string) => url === '/api/auth/logout'
      ? reply(200, { success: true })
      : ++checks === 1 ? reply(200, { sessionId: 'first' }) : reply(401, { code: 'SESSION_REPLACED' }));
    vi.stubGlobal('fetch', fetcher);
    localStorage.setItem('soma_user', '{"id":"member"}');
    await act(async () => { render(React.createElement(AutoLogoutProvider, null, 'Panel')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(replace).toHaveBeenCalledWith('/login?reason=replaced');
    expect(localStorage.getItem('soma_user')).toBeNull();
    expect(fetcher).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ body: JSON.stringify({ sessionId: 'first' }) }));
  });

  it('keeps the session during a network outage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await act(async () => { render(React.createElement(AutoLogoutProvider, null, 'Panel')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(replace).not.toHaveBeenCalled();
  });
});
