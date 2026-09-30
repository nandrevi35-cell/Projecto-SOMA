import { NextRequest } from 'next/server';
import { proxyToBackend, proxyJsonToBackend } from '@/lib/backendFetch';

export async function GET(_: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return proxyToBackend(`/groups/${slug}/receipt-automation`, { cache: 'no-store' });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return proxyJsonToBackend(`/groups/${slug}/receipt-automation`, 'POST', await request.json());
}
