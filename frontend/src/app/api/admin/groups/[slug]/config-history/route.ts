import { NextResponse } from 'next/server';
import { backendFetch } from '@/lib/backendFetch';

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const response = await backendFetch(`/groups/${slug}/config-history`);
    return NextResponse.json(await response.json(), { status: response.status });
  } catch {
    return NextResponse.json({ error: 'No se pudo cargar el historial' }, { status: 500 });
  }
}
