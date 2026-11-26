import { NextRequest, NextResponse } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Cómo se financiaría hoy un préstamo o actividad de ese monto. No escribe nada.
export async function GET(req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
    const { groupId } = await params;
    const amount = Number(req.nextUrl.searchParams.get('amount'));
    if (!Number.isFinite(amount) || amount <= 0) return NextResponse.json({ message: 'Monto inválido' }, { status: 400 });
    return proxyToBackend(`/capital/group/${encodeURIComponent(groupId)}/funding-preview?amount=${encodeURIComponent(amount.toFixed(2))}`);
}
