import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(_request: Request, { params }: { params: Promise<{ userId: string; goalId: string }> }) {
  const { userId, goalId } = await params;
  return proxyJsonToBackend(`/personal-management/${userId}/goals/${goalId}/archive`, 'POST', {});
}
