import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(req: NextRequest) {
    const body = await req.json();
    return proxyJsonToBackend('/charges/closeout/preview', 'POST', body);
}
