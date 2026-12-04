import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ userId: string; goalId: string }> }) {
  const { userId, goalId } = await params;
  return proxyJsonToBackend(`/personal-management/${userId}/goals/${goalId}`, 'PUT', await request.json());
}
