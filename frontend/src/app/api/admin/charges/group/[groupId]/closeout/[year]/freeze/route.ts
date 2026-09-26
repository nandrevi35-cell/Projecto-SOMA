import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(_req: Request, context: { params: Promise<{ groupId: string; year: string }> }) {
  const { groupId, year } = await context.params;
  return proxyJsonToBackend(`/charges/group/${groupId}/closeout/${year}/freeze`, 'POST', {});
}
