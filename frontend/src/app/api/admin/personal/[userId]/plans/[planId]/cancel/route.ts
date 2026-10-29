import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(_request: Request, { params }: { params: Promise<{ userId: string; planId: string }> }) {
  const { userId, planId } = await params;
  return proxyJsonToBackend(`/personal-management/${userId}/plans/${planId}/cancel`, 'POST', {});
}
