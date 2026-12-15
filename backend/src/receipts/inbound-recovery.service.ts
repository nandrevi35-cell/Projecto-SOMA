import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'crypto';
import { DatabaseService } from '../database.service';
import { WhatsAppService } from '../whatsapp.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import { ReceiptsWebhookService } from './receipts-webhook.service';
import { ReceiptsTextWebhookService } from './receipts-text-webhook.service';
import { buildInboundRecoveryAlert, InboundCandidate, InboundRecord, inboundCandidates } from './inbound-recovery';

/** Tiempo que se le da a n8n (descifrar la imagen, reintentos) antes de que el respaldo mire. */
export const INBOUND_GRACE_SECONDS = 180;
/** Hasta dónde mira hacia atrás: cubre un n8n o un backend caídos varias horas. */
export const INBOUND_WINDOW_HOURS = 6;

type Outcome = 'ingested' | 'deduped' | 'failed';

/**
 * Respaldo de TODO lo que entra por WhatsApp (docs/verificacion-de-whatsapp.md → «Todo lo que
 * llega»). Cada 3 minutos lee en Evolution los mensajes de las últimas horas y, para cada
 * comprobante o texto que n8n habría reenviado pero que SOMA no tiene, lo pasa por el MISMO
 * camino que el webhook (ReceiptsWebhookService / ReceiptsTextWebhookService). Cada mensaje
 * recuperado queda en `whatsapp_inbound_recoveries` y nunca se vuelve a pasar. La
 * administración recibe un aviso cuando hubo que recuperar algo (n8n está fallando).
 *
 * Lo que WhatsApp nunca le entregó a Evolution no está aquí: eso lo detecta el monitor del
 * servidor («Mensaje que no llegó al servidor», scripts/soma-monitor.sh).
 */
@Injectable()
export class InboundRecoveryService {
  private readonly logger = new Logger(InboundRecoveryService.name);
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly whatsapp: WhatsAppService,
    private readonly receipts: ReceiptsWebhookService,
    private readonly texts: ReceiptsTextWebhookService,
    @Optional() private readonly queue?: NotificationQueueService,
    @Optional() private readonly adminChannel?: AdminChannelService,
  ) {}

  @Cron('*/3 * * * *', { name: 'whatsapp-inbound-recovery' })
  async run(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.recover(now);
    } catch (cause) {
      this.logger.warn(`No se pudo revisar los mensajes entrantes en Evolution: ${String(cause)}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async recover(now: Date): Promise<number> {
    const to = new Date(now.getTime() - INBOUND_GRACE_SECONDS * 1000);
    const from = new Date(now.getTime() - INBOUND_WINDOW_HOURS * 3_600_000);
    const records = (await this.whatsapp.findMessagesBetween(from, to)) as InboundRecord[];
    const channel = this.adminChannel ? (await this.adminChannel.config()).jid ?? null : null;
    const candidates = inboundCandidates(records, channel);
    if (!candidates.length) return 0;

    const ids = candidates.map((c) => c.messageId);
    const known = await this.db.query(
      `SELECT message_id FROM whatsapp_receipt_intakes WHERE message_id = ANY($1::text[])
       UNION SELECT message_id FROM whatsapp_text_messages WHERE message_id = ANY($1::text[])
       UNION SELECT message_id FROM whatsapp_inbound_recoveries WHERE message_id = ANY($1::text[])`,
      [ids],
    );
    const seen = new Set((known.rows as Array<{ message_id: string }>).map((r) => r.message_id));
    const missing = candidates.filter((c) => !seen.has(c.messageId));

    const tally = { images: 0, texts: 0, failed: 0 };
    const recovered: string[] = [];
    for (const candidate of missing) {
      const { outcome, error } = await this.replay(candidate);
      await this.db.query(
        `INSERT INTO whatsapp_inbound_recoveries (message_id, kind, phone, chat_jid, sent_at, outcome, error)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (message_id) DO NOTHING`,
        [candidate.messageId, candidate.kind, candidate.phone, candidate.chatJid, candidate.sentAt, outcome, error ?? null],
      );
      if (outcome === 'failed') tally.failed++;
      else if (outcome === 'ingested') tally[candidate.kind === 'image' ? 'images' : 'texts']++;
      if (outcome !== 'deduped') recovered.push(candidate.messageId);
      this.logger.log(`Mensaje ${candidate.messageId} (${candidate.kind}) recuperado desde Evolution: ${outcome}${error ? ` (${error})` : ''}`);
    }
    if (recovered.length) await this.alert(tally, recovered);
    return recovered.length;
  }

  private async replay(candidate: InboundCandidate): Promise<{ outcome: Outcome; error?: string }> {
    try {
      if (candidate.kind === 'text') {
        const result = await this.texts.ingest({
          messageId: candidate.messageId,
          phone: candidate.phone,
          text: candidate.text,
          chatJid: candidate.chatJid,
          fromMe: false,
        });
        return { outcome: result.deduped ? 'deduped' : 'ingested' };
      }
      const media = await this.whatsapp.getMediaBase64(candidate.key);
      const result = await this.receipts.ingest({
        messageId: candidate.messageId,
        phone: candidate.phone,
        imageBase64: media.base64,
        mimetype: media.mimetype || candidate.mimetype,
        caption: candidate.text,
        chatJid: candidate.chatJid,
      });
      return { outcome: result.deduped || result.ignored ? 'deduped' : 'ingested' };
    } catch (cause) {
      return { outcome: 'failed', error: (cause instanceof Error ? cause.message : String(cause)).slice(0, 500) };
    }
  }

  private async alert(tally: { images: number; texts: number; failed: number }, messageIds: string[]): Promise<void> {
    if (!this.queue) return;
    const target = await adminTarget(this.adminChannel);
    if (!target) return;
    const text = buildInboundRecoveryAlert(tally);
    const fingerprint = createHash('sha256').update(messageIds.join(',')).digest('hex');
    const log = await this.db.query(
      `INSERT INTO notification_logs(phone,category,subtype,message,status,receipt_key)
       VALUES ($1,'custom','operational_alert',$2,'queued',$3)
       ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
      [target, text, `inbound-recovery:${fingerprint}`],
    );
    const logId = (log.rows[0] as { id: string } | undefined)?.id;
    if (logId) await this.queue.enqueue(target, text, () => Promise.resolve(), { priority: 'high', logIds: [logId] });
  }
}
