import { afterEach, describe, expect, it, vi } from 'vitest';
import { backendFetch } from '@/lib/backendFetch';
import { GET } from './route';

vi.mock('@/lib/backendFetch', () => ({ backendFetch: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('Android download proxy', () => {
  it('keeps the stream open after the response timeout on a slow download', async () => {
    vi.useFakeTimers();
    let source!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(controller) { source = controller; } });
    vi.mocked(backendFetch).mockResolvedValue(new Response(stream, {
      headers: { 'content-type': 'application/vnd.android.package-archive' },
    }));
    const response = await GET(new Request('https://soma.test'), { params: Promise.resolve({ path: ['a'.repeat(64)] }) });
    const signal = vi.mocked(backendFetch).mock.calls[0][1]?.signal;
    await vi.advanceTimersByTimeAsync(60000);
    expect(signal?.aborted).toBe(false);
    source.enqueue(new TextEncoder().encode('APK'));
    source.close();
    expect(await response.text()).toBe('APK');
    expect(response.headers.get('content-type')).toBe('application/vnd.android.package-archive');
  });

  it('times out when the upstream never responds', async () => {
    vi.useFakeTimers();
    vi.mocked(backendFetch).mockImplementation((_path, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('timeout')), { once: true });
    }));
    const pending = GET(new Request('https://soma.test'), { params: Promise.resolve({}) });
    await vi.advanceTimersByTimeAsync(30001);
    expect((await pending).status).toBe(502);
    expect(vi.getTimerCount()).toBe(0);
  });
});
