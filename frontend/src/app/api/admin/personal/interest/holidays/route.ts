import { NextRequest } from 'next/server';
import { proxyJsonToBackend, proxyToBackend } from '@/lib/backendFetch';

// Feriados bancarios: globales, no pertenecen a ningún usuario.
export async function GET() {
    return proxyToBackend('/personal-management/interest/holidays', { cache: 'no-store' });
}

export async function POST(request: NextRequest) {
    return proxyJsonToBackend('/personal-management/interest/holidays', 'POST', await request.json());
}
