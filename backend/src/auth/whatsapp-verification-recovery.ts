/**
 * Respaldo de la verificación del número (docs/verificacion-de-whatsapp.md), parte pura.
 *
 * El camino normal es Evolution → n8n → POST /webhooks/whatsapp-verification. Si n8n está
 * caído, se reinicia o el webhook falla, el mensaje queda guardado en Evolution y nadie lo
 * volvía a leer: el socio se quedaba sin respuesta. Esto extrae de los mensajes guardados en
 * Evolution los pedidos de verificación, con la MISMA regla que el nodo «Extraer Cedula» de
 * n8n (backend/scripts/n8n-whatsapp-verification.cjs).
 */

export interface EvolutionMessageRecord {
  key?: {
    id?: string;
    remoteJid?: string;
    remoteJidAlt?: string;
    fromMe?: boolean;
    participant?: string;
    participantAlt?: string;
    senderPn?: string;
  } | null;
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string } | null;
  } | null;
  messageTimestamp?: number | string | null;
}

export interface VerificationRequest {
  cedula: string;
  phone: string;
  messageId: string;
  chatJid: string;
  sentAt: Date;
}

const CEDULA_PATTERN = /Mi c[eé]dula es[:\s]*(\d{10})/i;

export function extractVerificationRequests(records: EvolutionMessageRecord[]): VerificationRequest[] {
  const out: VerificationRequest[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    const key = record?.key;
    if (!key?.id || key.fromMe) continue;
    const chatJid = String(key.remoteJid || '');
    // Solo chats privados: en un grupo o una difusión nadie verifica su número.
    if (!chatJid || chatJid.endsWith('@g.us') || chatJid.endsWith('@broadcast')) continue;
    const text = record.message?.conversation || record.message?.extendedTextMessage?.text || '';
    const match = text.match(CEDULA_PATTERN);
    if (!match) continue;
    if (seen.has(key.id)) continue;
    seen.add(key.id);
    const phone = key.remoteJidAlt || key.senderPn || key.participantAlt || key.participant || chatJid;
    const seconds = Number(record.messageTimestamp);
    out.push({
      cedula: match[1],
      phone,
      messageId: key.id,
      chatJid,
      sentAt: new Date(Number.isFinite(seconds) ? seconds * 1000 : 0),
    });
  }
  // El más reciente primero: si un socio escribió dos veces, el último manda.
  return out.sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
}
