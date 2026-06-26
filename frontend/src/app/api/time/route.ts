import { NextResponse, NextRequest } from 'next/server';
import { backendFetch, proxyJsonToBackend } from '@/lib/backendFetch';

export async function GET() {
    try {
        const res = await backendFetch('/time', { cache: 'no-store' });

        if (!res.ok) {
            // Fallback to real time if backend is unavailable
            return NextResponse.json({
                isSimulated: false,
                systemTime: new Date().toISOString(),
                realTime: new Date().toISOString(),
                offset: 0
            });
        }

        const data = await res.json();
        return NextResponse.json(data);
    } catch (error) {
        console.error('Error fetching time config:', error);
        // Return real time as fallback
        return NextResponse.json({
            isSimulated: false,
            systemTime: new Date().toISOString(),
            realTime: new Date().toISOString(),
            offset: 0
        });
    }
}

export async function POST(request: NextRequest) {
    const body = await request.json();
    return proxyJsonToBackend('/time', 'POST', body);
}
