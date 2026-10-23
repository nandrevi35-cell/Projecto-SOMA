import { describe, expect, it, vi } from 'vitest';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { POST } from './route';

vi.mock('@/lib/backendFetch', () => ({ proxyJsonToBackend: vi.fn() }));

describe('eliminar pendiente personal', () => {
  it('envía el vencimiento seleccionado al backend', async () => {
    vi.mocked(proxyJsonToBackend).mockResolvedValue(new Response('{}') as never);
    const request = new Request('https://bancasoma.online/api/admin/personal/user-1/obligations/obligation-1/deactivate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dueOn: '2026-10-01' }),
    });

    await POST(request, { params: Promise.resolve({ userId: 'user-1', obligationId: 'obligation-1' }) });

    expect(proxyJsonToBackend).toHaveBeenCalledWith(
      '/personal-management/user-1/obligations/obligation-1/deactivate',
      'POST',
      { dueOn: '2026-10-01' },
    );
  });
});
