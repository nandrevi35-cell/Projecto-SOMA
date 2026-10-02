import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(request: Request, { params }: { params: Promise<{ userId: string; obligationId: string }> }) {
  const { userId, obligationId } = await params;
  return proxyJsonToBackend(`/personal-management/${userId}/obligations/${obligationId}/deactivate`, 'POST', await request.json());
}
