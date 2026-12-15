import { proxyToBackend } from '@/lib/backendFetch';

// Fondo del cierre (docs/fondo-del-cierre.md): valores pendientes que se pueden pagar con él.
export async function GET(_req: Request, context: { params: Promise<{ groupId: string; year: string; userId: string }> }) {
  const { groupId, year, userId } = await context.params;
  return proxyToBackend(`/charges/group/${encodeURIComponent(groupId)}/closeout/${encodeURIComponent(year)}/fund/charges/${encodeURIComponent(userId)}`, { cache: 'no-store' });
}
