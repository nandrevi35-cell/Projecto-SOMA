import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(request: NextRequest, { params }: { params: Promise<{ userId: string; goalId: string }> }) {
  const { userId, goalId } = await params;
  return proxyJsonToBackend(`/personal-management/${userId}/goals/${goalId}/movements`, 'POST', await request.json());
}
