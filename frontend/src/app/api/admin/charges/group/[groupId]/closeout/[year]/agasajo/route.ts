import { proxyJsonToBackend } from '@/lib/backendFetch';

export async function PATCH(req: Request, context: { params: Promise<{ groupId: string; year: string }> }) {
  const { groupId, year } = await context.params;
  return proxyJsonToBackend(`/charges/group/${groupId}/closeout/${year}/agasajo`, 'PATCH', await req.json());
}
