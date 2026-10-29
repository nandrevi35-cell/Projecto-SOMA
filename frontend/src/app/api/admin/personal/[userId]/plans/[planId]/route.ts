import { NextRequest } from 'next/server';
import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ userId: string; planId: string }> }) {
  const { userId, planId } = await params;
  return proxyJsonToBackend(`/personal-management/${userId}/plans/${planId}`, 'PUT', await request.json());
}
