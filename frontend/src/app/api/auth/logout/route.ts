import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { backendFetch } from '@/lib/backendFetch';

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const body = await request.json().catch(() => ({}));
  const raw = cookieStore.get('soma_session')?.value;
  if (raw && body.sessionId) {
    try {
      const session = JSON.parse(raw);
      if (session.sessionId && session.sessionId !== body.sessionId) {
        // Una respuesta antigua no debe cerrar el ingreso nuevo de otra pestaña.
        return NextResponse.json({ superseded: true });
      }
    } catch { /* Cookie inválida: eliminarla. */ }
  }
  try {
    await backendFetch('/auth/logout', { method: 'POST' });
  } catch { /* El cierre local sigue disponible durante una caída del API. */ }
  cookieStore.delete('soma_session');
  return NextResponse.json({ success: true });
}
