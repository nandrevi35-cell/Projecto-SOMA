/**
 * Respaldo general de lo que entra por WhatsApp, parte pura (docs/verificacion-de-whatsapp.md
 * → «Todo lo que llega»).
 *
 * El camino normal es Evolution → n8n → POST /webhooks/whatsapp-receipt | whatsapp-text. Si n8n
 * está caído, se reinicia, el webhook falla o el backend no responde, el mensaje queda guardado
 * en Evolution y nadie lo volvía a leer. Esto elige, de los mensajes guardados en Evolution, los
 * que n8n habría reenviado, con las MISMAS reglas que sus nodos «Detectar Comprobante» y
 * «Detectar Texto Suelto»:
 *  - nunca mensajes propios (fromMe) — los códigos de vínculo de SOMA los escribe el admin;
 *  - comprobante = `imageMessage`; texto = `conversation` / `extendedTextMessage` sin imagen;
 *  - «Mi cédula es…» no: lo cubre WhatsappVerificationRecoveryService;
 *  - el canal de administración no: allí no hay pagos de socios.
 * Evolution guarda los chats privados bajo un `@lid`; el webhook que recibe n8n ya trae el
 * número, así que aquí se usa `remoteJidAlt` para que el backend vea lo mismo.
 */

export interface InboundRecord {
  key?: {
    id?: string;
    remoteJid?: string;
    remoteJidAlt?: string;
    fromMe?: boolean;
    participant?: string;
    participantAlt?: string;
  } | null;
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string } | null;
    imageMessage?: { caption?: string; mimetype?: string } | null;
  } | null;
  messageTimestamp?: number | string | null;
}

export interface InboundCandidate {
  kind: 'image' | 'text';
  messageId: string;
  /** Teléfono en dígitos, como lo manda n8n. */
  phone: string;
  /** Chat de origen, como lo manda n8n (`…@s.whatsapp.net` o `…@g.us`). */
  chatJid: string;
  text: string;
  mimetype: string;
  sentAt: Date;
  /** Clave original de Evolution, para descargar la imagen. */
  key: { id: string; remoteJid: string; fromMe: boolean };
}

const CEDULA_PATTERN = /Mi c[ée]dula es[:\s]*\d{10}/i;

function isLid(jid: string): boolean {
  return jid.endsWith('@lid');
}

export function inboundCandidates(records: InboundRecord[], adminChannelJid?: string | null): InboundCandidate[] {
  const out: InboundCandidate[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    const key = record?.key;
    if (!key?.id || key.fromMe || seen.has(key.id)) continue;
    const remoteJid = String(key.remoteJid || '');
    if (!remoteJid || remoteJid.endsWith('@broadcast') || remoteJid.endsWith('@newsletter')) continue;
    const isGroup = remoteJid.endsWith('@g.us');
    const chatJid = !isGroup && isLid(remoteJid) && key.remoteJidAlt ? key.remoteJidAlt : remoteJid;
    if (adminChannelJid && chatJid === adminChannelJid) continue;

    const image = record.message?.imageMessage;
    const text = record.message?.conversation || record.message?.extendedTextMessage?.text || '';
    let kind: InboundCandidate['kind'];
    if (image) kind = 'image';
    else if (text.trim()) {
      if (CEDULA_PATTERN.test(text)) continue;
      kind = 'text';
    } else continue;

    const senderJid = isGroup
      ? key.participantAlt || key.participant || remoteJid
      : chatJid;
    const phone = String(senderJid).replace(/@.*/, '');
    if (!phone) continue;
    seen.add(key.id);
    const seconds = Number(record.messageTimestamp);
    out.push({
      kind,
      messageId: key.id,
      phone,
      chatJid,
      text: kind === 'image' ? image?.caption || '' : text,
      mimetype: image?.mimetype || 'image/jpeg',
      sentAt: new Date(Number.isFinite(seconds) ? seconds * 1000 : 0),
      key: { id: key.id, remoteJid, fromMe: false },
    });
  }
  // En el orden en que llegaron: un texto que aclara un comprobante va después de la foto.
  return out.sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
}

export function buildInboundRecoveryAlert(input: { images: number; texts: number; failed: number }): string {
  const parts: string[] = [];
  if (input.images) parts.push(`${input.images} ${input.images === 1 ? 'comprobante' : 'comprobantes'}`);
  if (input.texts) parts.push(`${input.texts} ${input.texts === 1 ? 'mensaje de texto' : 'mensajes de texto'}`);
  const lines = [
    '*SOMA · Mensajes recuperados*',
    parts.length
      ? `n8n no le pasó a SOMA ${parts.join(' y ')}. SOMA los leyó directo de WhatsApp y los procesó como siempre.`
      : 'n8n no le pasó a SOMA algunos mensajes.',
  ];
  if (input.failed) {
    lines.push(`${input.failed === 1 ? '1 no se pudo' : `${input.failed} no se pudieron`} recuperar (la imagen ya no se puede descargar o SOMA falló): revisa ese chat en el celular de SOMA.`);
  }
  lines.push('Si se repite, revisa que n8n esté funcionando.');
  return lines.join('\n\n');
}
