import { NextRequest, NextResponse } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
import { sanitizeCycleChargesBody } from '@/lib/cycleChargePlan';

type Params = { params: Promise<{ slug: string }> };

/** «Crear valores del año»: cuota, gestión y agasajo en un paso (cuerpo exacto del DTO). */
export async function POST(request: NextRequest, { params }: Params) {
    const { slug } = await params;
    const body = sanitizeCycleChargesBody(await request.json().catch(() => ({})));
    if (!body.members.length) return NextResponse.json({ message: 'Elige al menos un socio y un concepto' }, { status: 400 });
    return proxyJsonToBackend(`/groups/${encodeURIComponent(slug)}/cycle-charges`, 'POST', body);
}
