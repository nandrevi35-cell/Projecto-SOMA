import { proxyToBackend } from '@/lib/backendFetch';

export async function GET() {
    return proxyToBackend('/receipt-review/pending', { cache: 'no-store' });
}
