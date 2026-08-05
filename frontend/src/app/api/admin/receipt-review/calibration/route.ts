import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(req: Request) {
    const days = new URL(req.url).searchParams.get('days') || '90';
    return proxyToBackend(`/receipt-review/calibration?days=${encodeURIComponent(days)}`, { cache: 'no-store' });
}
