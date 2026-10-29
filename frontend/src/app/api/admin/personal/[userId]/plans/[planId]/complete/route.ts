import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(request: Request, { params }: { params: Promise<{ userId: string; planId: string }> }) {
  const { userId, planId } = await params;
  return proxyJsonToBackend(`/personal-management/${userId}/plans/${planId}/complete`, 'POST', await request.json());
}
