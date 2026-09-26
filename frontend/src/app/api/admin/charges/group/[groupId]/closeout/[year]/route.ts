import { proxyToBackend } from '@/lib/backendFetch';

export async function GET(_req: Request, context: { params: Promise<{ groupId: string; year: string }> }) {
  const { groupId, year } = await context.params;
  return proxyToBackend(`/charges/group/${groupId}/closeout/${year}`, { cache: 'no-store' });
}
