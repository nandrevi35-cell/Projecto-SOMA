import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const query = new URLSearchParams();
  const until = request.nextUrl.searchParams.get('until');
  const interest = request.nextUrl.searchParams.get('interest');
  if (until) query.set('until', until);
  if (interest) query.set('interest', interest);
  const suffix = query.size ? `?${query}` : '';
  return proxyToBackend(`/personal-management/${userId}/plans/projection${suffix}`, { cache: 'no-store' });
}
