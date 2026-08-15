import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendFetch';

// Botón de prueba manual del recordatorio semanal de capital pendiente a socios
// suspendidos (corre solo por @Cron los lunes 8am Ecuador) -- ver
// NotificationAutomationService.runSuspendedDebtReminder. groupId opcional acota la
// prueba a un solo grupo; omitido, evalúa todos los grupos.
export async function POST(req: NextRequest) {
    const groupId = req.nextUrl.searchParams.get('groupId');
    const qs = groupId ? `?groupId=${encodeURIComponent(groupId)}` : '';
    return proxyToBackend(`/notifications/suspended-reminder/run${qs}`, { method: 'POST' });
}
