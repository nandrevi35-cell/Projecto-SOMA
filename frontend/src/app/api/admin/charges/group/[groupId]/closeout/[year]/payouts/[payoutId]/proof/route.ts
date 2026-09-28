import { backendFetch } from '@/lib/backendFetch';

export async function GET(_req: Request, context: { params: Promise<{ groupId: string; year: string; payoutId: string }> }) {
  const { groupId, year, payoutId } = await context.params;
  const response = await backendFetch(`/charges/group/${groupId}/closeout/${year}/payouts/${payoutId}/proof`);
  return new Response(response.body, {
    status: response.status,
    headers: {
      'Content-Type': response.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Disposition': response.headers.get('Content-Disposition') || 'inline',
      'Cache-Control': 'private, no-store',
    },
  });
}
