import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

type Context = { params: Promise<{ slug: string }> };
export async function GET(_request: NextRequest, { params }: Context) {
  const { slug } = await params;
  const response = await backendFetch(`/groups/${slug}/annual-policy`);
  return NextResponse.json(await response.json(), { status: response.status });
}
export async function POST(request: NextRequest, { params }: Context) {
  const { slug } = await params;
  const response = await backendFetch(`/groups/${slug}/annual-policy`, {
    method: 'POST', body: JSON.stringify(await request.json()),
  });
  return NextResponse.json(await response.json(), { status: response.status });
}
