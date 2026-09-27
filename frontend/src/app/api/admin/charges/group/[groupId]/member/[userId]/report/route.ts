import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ groupId: string; userId: string }> },
) {
  const { groupId, userId } = await params;
  return proxyToBackend(`/charges/group/${encodeURIComponent(groupId)}/member/${encodeURIComponent(userId)}/report`, { cache: 'no-store' });
}
