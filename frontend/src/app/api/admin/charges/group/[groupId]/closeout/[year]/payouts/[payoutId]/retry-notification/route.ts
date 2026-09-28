import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(_req: Request, context: { params: Promise<{ groupId: string; year: string; payoutId: string }> }) {
  const { groupId, year, payoutId } = await context.params;
  return proxyJsonToBackend(`/charges/group/${groupId}/closeout/${year}/payouts/${payoutId}/retry-notification`, 'POST', {});
}
