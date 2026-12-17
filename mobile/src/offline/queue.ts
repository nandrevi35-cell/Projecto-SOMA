// Movimientos (gasto o ingreso) anotados sin internet en «Mis finanzas» (docs/app-sin-internet.md).
// Esperan en el celular y se mandan solos al reconectarse, cada uno con su `requestId`: si un envío
// se repite porque no llegó la respuesta, el servidor devuelve el que ya creó en vez de duplicarlo.
// Mientras esperan no tocan ningún saldo: el teléfono no suma dinero, solo los lista.

export type QueuedMovement = {
  /** El `requestId` del movimiento: también su id en la cola. */
  id: string;
  createdAt: number;
  body: { kind: "income" | "expense"; amount: number; occurredOn: string; description: string; categoryId?: string; notes?: string; requestId: string; account?: "bank" | "cash" };
  /** Por qué el servidor lo rechazó (si lo hizo); se queda a la vista hasta que el socio lo quite. */
  error?: string;
};

/** Lo guardado en el celular: se descarta lo que no tenga la forma esperada. */
export function parseQueue(raw: string | null): QueuedMovement[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(
      (item): item is QueuedMovement =>
        !!item &&
        typeof item === "object" &&
        typeof (item as QueuedMovement).id === "string" &&
        typeof (item as QueuedMovement).createdAt === "number" &&
        !!(item as QueuedMovement).body &&
        typeof (item as QueuedMovement).body.amount === "number" &&
        ((item as QueuedMovement).body.kind === "income" || (item as QueuedMovement).body.kind === "expense"),
    );
  } catch {
    return [];
  }
}

export type SendResult = { ok: true } | { ok: false; retry: boolean; message: string };

/**
 * Manda la cola en orden. Un fallo de conexión (o de sesión) detiene todo y deja lo que falta para
 * después; un rechazo del servidor marca ese movimiento con el motivo y sigue con el resto.
 */
export async function flushQueue(queue: QueuedMovement[], send: (item: QueuedMovement) => Promise<SendResult>) {
  const left: QueuedMovement[] = [];
  let sent = 0;
  let stopped = false;
  for (const item of queue) {
    if (stopped || item.error) {
      left.push(item);
      continue;
    }
    const result = await send(item);
    if (result.ok) {
      sent += 1;
      continue;
    }
    if (result.retry) {
      stopped = true;
      left.push(item);
    } else {
      left.push({ ...item, error: result.message });
    }
  }
  return { left, sent, stopped };
}
