import { proxyJsonToBackend } from '@/lib/backendFetch';

// Avisos por WhatsApp de un descuento del fondo del cierre ya hecho (sin duplicar; docs/fondo-del-cierre.md).
export async function POST(_req: Request, context: { params: Promise<{ groupId: string; year: string; payoutId: string }> }) {
  const { groupId, year, payoutId } = await context.params;
  return proxyJsonToBackend(`/charges/group/${encodeURIComponent(groupId)}/closeout/${encodeURIComponent(year)}/fund/debits/${encodeURIComponent(payoutId)}/notify`, 'POST', {});
}
