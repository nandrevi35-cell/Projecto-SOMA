import { proxyToBackend } from '@/lib/backendFetch';

export async function GET() {
    return proxyToBackend('/charges/ping');
}
