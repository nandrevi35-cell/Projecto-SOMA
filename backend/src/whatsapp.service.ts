import { Injectable } from '@nestjs/common';

export interface WhatsAppResult {
  success: boolean;
  id: string | null;
  error?: string;
}

@Injectable()
export class WhatsAppService {
  private readonly apiUrl =
    process.env.EVOLUTION_API_URL || 'http://localhost:8080';
  private readonly apiKey = process.env.EVOLUTION_API_KEY ?? '';
  private readonly instanceName = process.env.EVOLUTION_INSTANCE_NAME || 'SOMA';

  /** Chat de un grupo de WhatsApp (`…@g.us`): se envía tal cual, sin normalizar como teléfono. */
  static isGroupJid(number: string | null | undefined): boolean {
    return /^[0-9]+(-[0-9]+)?@g\.us$/.test((number || '').trim());
  }

  formatNumber(number: string): string {
    if (WhatsAppService.isGroupJid(number)) return number.trim();
    let clean = (number || '').replace(/\D/g, '');
    if (clean.startsWith('09') && clean.length === 10)
      clean = '593' + clean.substring(1);
    return clean;
  }
  private typingDelayMs(text: string) {
    return Math.min(
      6000,
      1200 + text.length * 35 + Math.floor(Math.random() * 900),
    );
  }
  private async request(path: string, body: unknown) {
    const response = await fetch(
      `${this.apiUrl}/${path}/${this.instanceName}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: this.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
      },
    );
    if (!response.ok)
      throw new Error(`Evolution respondió HTTP ${response.status}`);
    return response.json();
  }
  /**
   * «Abrir el chat» antes de escribir, como una persona: todo lo que ese contacto mandó y
   * sigue sin leer queda en visto (doble check azul), aunque sea de hace semanas. Regla del
   * usuario (2026-12-08): todo chat al que SOMA responde queda en visto.
   *
   * WhatsApp guarda los mensajes de muchos contactos bajo un identificador `@lid` y no bajo
   * su número; Evolution los encuentra por `key.remoteJidAlt` (el número). Antes se marcaba
   * con el número y WhatsApp no lo asociaba al chat: el visto nunca aparecía.
   * Nunca en un grupo de WhatsApp (pide el participante). Es una cortesía: si falla, nada se
   * frena. Devuelve cuántos mensajes marcó.
   */
  async markChatRead(target: string | null | undefined): Promise<number> {
    const raw = String(target || '').trim();
    if (!raw || WhatsAppService.isGroupJid(raw) || raw.endsWith('@g.us') || raw.endsWith('@broadcast')) return 0;
    const wheres = raw.endsWith('@lid')
      ? [{ key: { remoteJid: raw } }]
      : (() => {
          const digits = this.formatNumber(raw.replace(/@.*$/, ''));
          if (!digits) return [];
          const jid = `${digits}@s.whatsapp.net`;
          return [{ key: { remoteJid: jid } }, { key: { remoteJidAlt: jid } }];
        })();
    try {
      const unread = new Map<string, { remoteJid: string; fromMe: false; id: string }>();
      for (const where of wheres) {
        const data = await this.request('chat/findMessages', { where, page: 1, offset: 50 });
        const rows = (data?.messages?.records || []) as Array<{ key?: { id?: string; remoteJid?: string; fromMe?: boolean } }>;
        for (const row of rows) {
          const key = row.key;
          if (!key?.id || !key.remoteJid || key.fromMe) continue;
          unread.set(key.id, { remoteJid: key.remoteJid, fromMe: false, id: key.id });
        }
      }
      if (!unread.size) return 0;
      await this.request('chat/markMessageAsRead', { readMessages: [...unread.values()] });
      return unread.size;
    } catch {
      return 0;
    }
  }

  /** Visto en el chat de un mensaje que SOMA procesó (comprobante, texto, verificación). */
  async markAsRead(chatJid: string | null | undefined, messageId: string | null | undefined): Promise<boolean> {
    if (!String(messageId || '').trim()) return false;
    return (await this.markChatRead(chatJid)) > 0;
  }

  /**
   * Mensajes que Evolution guardó entre dos instantes, del más reciente al más antiguo (todos
   * los chats). Lo usan los respaldos de la verificación del número y de los mensajes entrantes. Si Evolution no responde,
   * lanza: «no sé» nunca se trata como «no hay mensajes».
   */
  async findMessagesBetween(from: Date, to: Date, maxPages = 5): Promise<unknown[]> {
    const records: unknown[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const data = await this.request('chat/findMessages', {
        where: { messageTimestamp: { gte: from.toISOString(), lte: to.toISOString() } },
        page,
        offset: 100,
      });
      const rows = (data?.messages?.records || []) as unknown[];
      records.push(...rows);
      if (rows.length < 100) break;
    }
    return records;
  }

  /**
   * Imagen de un mensaje guardado en Evolution, descifrada, en base64 (lo mismo que hace el
   * nodo «Descifrar Imagen» de n8n). Lanza si Evolution no la puede entregar.
   */
  async getMediaBase64(key: { id: string; remoteJid: string; fromMe: boolean }): Promise<{ base64: string; mimetype?: string }> {
    const data = (await this.request('chat/getBase64FromMediaMessage', { message: { key } })) as { base64?: string; mimetype?: string } | null;
    if (!data?.base64) throw new Error('Evolution no devolvió la imagen');
    return { base64: data.base64, mimetype: data.mimetype };
  }

  async numberExists(number: string): Promise<boolean> {
    const clean = this.formatNumber(number);
    if (!clean) return false;
    // Un grupo no es un número: Evolution no lo valida con whatsappNumbers.
    if (WhatsAppService.isGroupJid(clean)) return true;
    try {
      const data = await this.request('chat/whatsappNumbers', {
        numbers: [clean],
      });
      return (
        !Array.isArray(data) ||
        data.length === 0 ||
        (
          data.find((row: any) => this.formatNumber(row.number) === clean) ||
          data[0]
        )?.exists !== false
      );
    } catch {
      return true;
    }
  }
  async findRecentAcceptedMessage(
    number: string,
    text: string,
    since: number,
  ): Promise<{ id: string; status?: string } | null> {
    const clean = this.formatNumber(number);
    if (!clean) return null;
    // Query failure throws: unknown outcome is never evidence that a resend is safe.
    for (let page = 1; page <= 10; page++) {
      const data = await this.request('chat/findMessages', {
        where: { key: { remoteJid: WhatsAppService.isGroupJid(clean) ? clean : `${clean}@s.whatsapp.net`, fromMe: true } },
        page,
        offset: 100,
      });
      const rows = data?.messages?.records || [];
      for (const row of rows) {
        const content =
          row?.message?.conversation ||
          row?.message?.imageMessage?.caption ||
          row?.message?.documentMessage?.caption ||
          row?.message?.extendedTextMessage?.text ||
          '';
        if (
          content === text &&
          Number(row.messageTimestamp) * 1000 >= since - 1000 &&
          row.key?.id
        )
          return { id: row.key.id, status: row.status };
      }
      if (rows.length < 100) return null;
    }
    throw new Error(
      'El historial excede la ventana segura de reconciliación; requiere revisión',
    );
  }
  async findRecentDeliveredMessage(
    number: string,
    text: string,
    since: number,
  ): Promise<boolean> {
    const result = await this.findRecentAcceptedMessage(number, text, since);
    return (
      !!result &&
      ['DELIVERY_ACK', 'READ', 'PLAYED'].includes(result.status || '')
    );
  }
  async sendTextWithResult(
    number: string,
    text: string,
  ): Promise<WhatsAppResult> {
    const clean = this.formatNumber(number);
    if (!clean)
      return { success: false, id: null, error: 'Número de WhatsApp inválido' };
    // Antes de escribir, SOMA «abre el chat»: lo pendiente de esa persona queda en visto.
    await this.markChatRead(clean);
    try {
      const data = await this.request('message/sendText', {
        number: clean,
        text,
        delay: this.typingDelayMs(text),
      });
      return {
        success: true,
        id: data.key?.id || data.message?.key?.id || null,
      };
    } catch (cause) {
      return {
        success: false,
        id: null,
        error: cause instanceof Error ? cause.message : 'Fallo de WhatsApp',
      };
    }
  }
  async sendMediaWithResult(
    number: string,
    caption: string,
    media: {
      content: Buffer;
      mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
      fileName: string;
    },
  ): Promise<WhatsAppResult> {
    const clean = this.formatNumber(number);
    if (!clean)
      return { success: false, id: null, error: 'Número de WhatsApp inválido' };
    await this.markChatRead(clean);
    try {
      const data = await this.request('message/sendMedia', {
        number: clean,
        mediatype: media.mimeType === 'application/pdf' ? 'document' : 'image',
        mimetype: media.mimeType,
        caption,
        media: media.content.toString('base64'),
        fileName: media.fileName,
        filename: media.fileName,
        delay: this.typingDelayMs(caption),
      });
      return { success: true, id: data.key?.id || null };
    } catch (cause) {
      return {
        success: false,
        id: null,
        error: cause instanceof Error ? cause.message : 'Fallo de WhatsApp',
      };
    }
  }
  async sendText(number: string, text: string): Promise<boolean> {
    return (await this.sendTextWithResult(number, text)).success;
  }
  async sendMedia(
    number: string,
    caption: string,
    media: {
      content: Buffer;
      mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
      fileName: string;
    },
  ): Promise<boolean> {
    return (await this.sendMediaWithResult(number, caption, media)).success;
  }
}
