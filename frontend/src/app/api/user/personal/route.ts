import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(request: Request) {
  const month = new URL(request.url).searchParams.get('month');
  return proxyToBackend(`/personal-management/me${month ? `?month=${encodeURIComponent(month)}` : ''}`, { cache: 'no-store' });
}
