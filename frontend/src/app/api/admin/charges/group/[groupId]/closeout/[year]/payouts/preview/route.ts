import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function POST(req: Request, context: { params: Promise<{ groupId: string; year: string }> }) {
  const { groupId, year } = await context.params;
  return proxyJsonToBackend(`/charges/group/${groupId}/closeout/${year}/payouts/preview`, 'POST', await req.json());
}
