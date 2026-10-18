import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(request: Request, { params }: { params: Promise<{ userId: string }> }) {
    const { userId } = await params;
    const search = new URL(request.url).searchParams;
    const query = new URLSearchParams();
    for (const key of ['months', 'monthlyDeposit']) {
        const value = search.get(key);
        if (value !== null) query.set(key, value);
    }
    const suffix = query.toString();
    return proxyToBackend(`/personal-management/${userId}/interest/projection${suffix ? `?${suffix}` : ''}`, { cache: 'no-store' });
}
