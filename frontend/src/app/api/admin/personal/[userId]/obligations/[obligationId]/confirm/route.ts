import { proxyToBackend } from '@/lib/backendFetch';
export async function POST(_request: Request, { params }: { params: Promise<{ userId: string; obligationId: string }> }) {
  const { userId, obligationId } = await params;
  return proxyToBackend(`/personal-management/${userId}/obligations/${obligationId}/confirm`, { method: 'POST' });
}
