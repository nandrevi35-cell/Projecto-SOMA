import { proxyJsonToBackend } from '@/lib/backendFetch';

// Descontar del fondo del cierre para pagar valores pendientes (docs/fondo-del-cierre.md).
export async function POST(req: Request, context: { params: Promise<{ groupId: string; year: string }> }) {
  const { groupId, year } = await context.params;
  return proxyJsonToBackend(`/charges/group/${encodeURIComponent(groupId)}/closeout/${encodeURIComponent(year)}/fund/debits`, 'POST', await req.json());
}
