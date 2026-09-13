import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';
export async function POST(request: NextRequest, { params }: { params: Promise<{ userId: string; obligationId: string }> }) {
  const { userId, obligationId } = await params;
  return proxyJsonToBackend(`/personal-management/${userId}/obligations/${obligationId}/postpone`, 'POST', await request.json());
}
