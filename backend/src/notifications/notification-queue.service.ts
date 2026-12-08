import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { PoolClient } from 'pg';
import { randomUUID } from 'crypto';
import { WhatsAppService } from '../whatsapp.service';
import { DatabaseService } from '../database.service';

/**
 * Horario de envío (hora de Ecuador): lo que no es urgente no sale de noche. Devuelve null
 * si ahora se puede enviar, o el próximo momento en que sí (las 8:00 de hoy o de mañana).
 */
export function nextSendWindow(now: Date): Date | null {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const hour = get('hour');
  if (hour >= SEND_FROM_HOUR && hour < SEND_UNTIL_HOUR) return null;
  // Ecuador es UTC-5 fijo: las 8:00 de allá son las 13:00 UTC.
  const day = Date.UTC(get('year'), get('month') - 1, get('day'), SEND_FROM_HOUR + 5);
  return new Date(hour >= SEND_UNTIL_HOUR ? day + 24 * 60 * 60 * 1000 : day);
}
export const SEND_FROM_HOUR = 8;
export const SEND_UNTIL_HOUR = 20;
export type Priority = 'high' | 'normal' | 'scheduled';

/** Códigos de activación y recuperación: no los frena el tope diario ni lo consumen. */
export const ACCESS_SOURCE_PREFIX = 'access:';

export interface EnqueueOptions {
  /** Código de acceso (vence en 15 minutos): sale aunque se haya llegado al tope diario. */
  access?: boolean;
  /**
   * `high`: al momento y antes que lo demás (códigos, respuestas a comprobantes, alertas).
   * `normal`: lo que dispara una acción de la administración (aval, préstamo, ahorro extra…):
   * sale al momento, a ritmo humano. `scheduled`: lo que manda SOMA solo por calendario
   * (recordatorios, bienvenida, cumpleaños, atrasos, chat del grupo…): solo de 8:00 a 20:00.
   */
  priority?: Priority;
  delaySeconds?: number;
  logIds?: string[];
  reconcileSince?: Date;
  client?: PoolClient;
  deferDispatch?: boolean;
}
type Media = {
  content: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  fileName: string;
};
type Callback = (success: boolean, error?: string) => Promise<void> | void;
interface Message {
  id: string;
  phone: string;
  text: string;
  priority: Priority;
  delaySeconds?: number;
  media?: Media;
  onResult: Callback;
  shouldSend?: () => Promise<boolean>;
}

/** PostgreSQL is the delivery queue; memory only holds the next jobs to dispatch. */
@Injectable()
export class NotificationQueueService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificationQueueService.name);
  private queue: Message[] = [];
  private scheduled = new Set<string>();
  private isProcessing = false;
  private shuttingDown = false;
  private currentSendPromise: Promise<void> | null = null;
  private recovering = false;
  private sentToday = 0;
  private dayKey = '';
  private processedSinceBreak = 0;
  private consecutiveFailures = 0;
  private pausedUntil = 0;

  constructor(
    private whatsapp: WhatsAppService,
    private db: DatabaseService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.recoverPending();
  }
  async onApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    if (this.currentSendPromise) await this.currentSendPromise;
  }

  enqueue(
    phone: string,
    text: string,
    onResult: Callback,
    options: EnqueueOptions = {},
  ): Promise<boolean> {
    return this.persist(phone, text, onResult, options);
  }
  enqueueMedia(
    phone: string,
    text: string,
    media: Media,
    onResult: Callback,
    options: EnqueueOptions & { shouldSend?: () => Promise<boolean> } = {},
  ): Promise<boolean> {
    return this.persist(
      phone,
      text,
      onResult,
      options,
      media,
      options.shouldSend,
    );
  }

  private async persist(
    phone: string,
    text: string,
    onResult: Callback,
    options: EnqueueOptions,
    media?: Media,
    shouldSend?: () => Promise<boolean>,
  ): Promise<boolean> {
    try {
      const runner = options.client || this.db;
      const logIds = options.logIds || [];
      const sourceKey = logIds.length
        ? `log:${[...logIds].sort()[0]}`
        : `${options.access ? ACCESS_SOURCE_PREFIX : 'message:'}${randomUUID()}`;
      const result = await runner.query(
        `WITH delivery AS (
        INSERT INTO notification_deliveries(source_key,phone,message,media,priority,created_at,attempts)
        VALUES ($1,$2,$3,$4,$5,COALESCE($7::timestamptz,NOW()),CASE WHEN $7::timestamptz IS NULL THEN 0 ELSE 1 END) ON CONFLICT (source_key) DO UPDATE SET source_key=EXCLUDED.source_key RETURNING *
      ), linked AS (
        UPDATE notification_logs SET delivery_id=delivery.id FROM delivery WHERE notification_logs.id=ANY($6::uuid[]) RETURNING notification_logs.id
      ) SELECT * FROM delivery`,
        [
          sourceKey,
          phone,
          text,
          media
            ? JSON.stringify({
                content: media.content.toString('base64'),
                mimeType: media.mimeType,
                fileName: media.fileName,
              })
            : null,
          options.priority || 'normal',
          logIds,
          options.reconcileSince || null,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('No se pudo guardar la entrega');
      if (!logIds.length)
        await runner.query(
          `INSERT INTO notification_logs(phone,category,message,status,delivery_id)
        VALUES ($1,'custom',$2,'queued',$3)`,
          [phone, text, row.id],
        );
      if (!options.deferDispatch && ['queued', 'retry'].includes(row.state))
        this.schedule({
          id: row.id,
          phone: row.phone,
          text: row.message,
          onResult,
          media,
          shouldSend,
          priority: options.priority || 'normal',
          delaySeconds: options.delaySeconds,
        });
      return true;
    } catch (cause) {
      // Existing notification_logs remain visible and the periodic recovery links them.
      this.logger.error('No se pudo persistir una entrega de WhatsApp', cause);
      return false;
    }
  }

  private schedule(message: Message) {
    if (this.shuttingDown || this.scheduled.has(message.id)) return;
    this.scheduled.add(message.id);
    // FIFO within each priority; do not reverse earlier receipt confirmations.
    const position =
      message.priority === 'high'
        ? this.queue.findIndex((item) => item.priority !== 'high')
        : -1;
    if (position < 0) this.queue.push(message);
    else this.queue.splice(position, 0, message);
    if (!this.isProcessing) void this.processQueue();
  }

  @Cron('*/1 * * * *', { name: 'recover-whatsapp-deliveries' })
  async recoverPending(): Promise<void> {
    if (this.recovering || this.shuttingDown) return;
    this.recovering = true;
    try {
      // Recover logs created before persistence (or by the previous application).
      // Only consolidated contributor rows represent one physical family message.
      const orphaned = await this.db
        .query(`SELECT phone,message,closeout_payout_id,array_agg(id ORDER BY id) AS log_ids,min(created_at) AS first_created_at
        FROM notification_logs WHERE status='queued' AND delivery_id IS NULL AND created_at < NOW()-INTERVAL '3 minutes'
        GROUP BY phone,message,closeout_payout_id,
          CASE WHEN category='consolidated' THEN coalesce(group_id::text,'') || ':' || created_at::date::text ELSE id::text END`);
      for (const row of orphaned.rows) {
        let media: Media | undefined;
        if (row.closeout_payout_id) {
          const proof = await this.db.query(
            'SELECT content,mime_type,file_name FROM annual_closeout_payout_proofs WHERE payout_id=$1',
            [row.closeout_payout_id],
          );
          if (!proof.rows.length) continue;
          media = {
            content: proof.rows[0].content,
            mimeType: proof.rows[0].mime_type,
            fileName: proof.rows[0].file_name,
          };
        }
        await this.persist(
          row.phone,
          row.message,
          async () => {},
          {
            priority: 'high',
            logIds: row.log_ids,
            reconcileSince: new Date(row.first_created_at),
          },
          media,
        );
      }
      await this.db
        .query(`UPDATE notification_deliveries SET state='review',lease_until=NULL,error='Se agotaron los intentos; requiere revisión'
        WHERE attempts>=5 AND state IN ('retry','processing') AND (lease_until IS NULL OR lease_until<NOW())`);
      await this.db
        .query(`UPDATE notification_logs n SET status='sent',sent_at=coalesce(n.sent_at,d.accepted_at)
        FROM notification_deliveries d WHERE n.delivery_id=d.id AND n.status='queued' AND d.state IN ('accepted','delivered','read')`);
      const result = await this.db.query(`SELECT * FROM notification_deliveries
        WHERE state IN ('queued','retry','processing') AND next_attempt_at<=NOW()
          AND (lease_until IS NULL OR lease_until<NOW()) AND attempts<5
        ORDER BY CASE WHEN priority='high' THEN 0 ELSE 1 END,created_at LIMIT 100`);
      for (const row of result.rows)
        this.schedule({
          id: row.id,
          phone: row.phone,
          text: row.message,
          priority: row.priority,
          media: row.media
            ? {
                ...row.media,
                content: Buffer.from(row.media.content, 'base64'),
              }
            : undefined,
          onResult: async () => {},
          delaySeconds: row.priority === 'high' ? 5 : undefined,
        });
      await this.restoreDailyCount();
    } catch (cause) {
      this.logger.error('No se pudo recuperar la cola de WhatsApp', cause);
    } finally {
      this.recovering = false;
    }
  }

  private async restoreDailyCount() {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Guayaquil',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const result = await this.db.query(
      `SELECT COUNT(*)::int AS count FROM notification_deliveries
      WHERE accepted_at IS NOT NULL AND (accepted_at AT TIME ZONE 'America/Guayaquil')::date=$1::date
        AND source_key NOT LIKE '${ACCESS_SOURCE_PREFIX}%'`,
      [today],
    );
    this.dayKey = today;
    this.sentToday = Number(result.rows[0]?.count || 0);
  }

  private async processQueue(): Promise<void> {
    this.isProcessing = true;
    try {
      while (this.queue.length && !this.shuttingDown) {
        const message = this.queue.shift()!;
        try {
          const priorityDelay =
            message.priority === 'high'
              ? 5
              : 20 + Math.floor(Math.random() * 71);
          let seconds = message.delaySeconds ?? priorityDelay;
          if (message.priority !== 'high' && ++this.processedSinceBreak >= 12) {
            this.processedSinceBreak = 0;
            seconds += 60 + Math.floor(Math.random() * 121);
          }
          if (Date.now() < this.pausedUntil)
            seconds += Math.ceil((this.pausedUntil - Date.now()) / 1000);
          await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
          if (this.shuttingDown) break;
          this.currentSendPromise = this.dispatch(message);
          await this.currentSendPromise;
        } catch (cause) {
          this.logger.error('La entrega se recuperará desde PostgreSQL', cause);
        } finally {
          this.currentSendPromise = null;
          this.scheduled.delete(message.id);
        }
      }
    } finally {
      this.isProcessing = false;
    }
  }

  /** Próximo momento permitido para lo no urgente (null = ahora). Aislado para las pruebas. */
  protected sendWindowFrom(now: Date): Date | null {
    return nextSendWindow(now);
  }

  private async dispatch(message: Message): Promise<void> {
    // One worker owns a physical message. A crash expires the lease for recovery.
    const claimed = await this.db.query(
      `UPDATE notification_deliveries SET state='processing',lease_until=NOW()+INTERVAL '5 minutes',attempts=attempts+1
      WHERE id=$1 AND state IN ('queued','retry','processing') AND next_attempt_at<=NOW()
        AND (lease_until IS NULL OR lease_until<NOW()) AND attempts<5 RETURNING *`,
      [message.id],
    );
    const job = claimed.rows[0] as { source_key?: string; priority?: string; attempts: number; created_at: Date } | undefined;
    if (!job) return;
    // Lo que SOMA manda solo por calendario (recordatorios, bienvenidas, avisos al grupo…) no
    // sale de noche: queda para las 8:00. Lo que dispara la administración desde el panel (un
    // aval, un préstamo…) sale al momento: antes también esperaba, y un aval asignado a las
    // 20:00 no avisaba hasta el día siguiente.
    const window = job.priority === 'scheduled' ? this.sendWindowFrom(new Date()) : null;
    if (window) {
      await this.db.query(
        `UPDATE notification_deliveries SET state='queued',attempts=attempts-1,lease_until=NULL,
        next_attempt_at=$2,error='Aplazado al horario de envío (8:00 a 20:00)' WHERE id=$1`,
        [message.id, window],
      );
      return;
    }
    const access = String(job.source_key || '').startsWith(ACCESS_SOURCE_PREFIX);
    await this.restoreDailyCount();
    // Un código vence en 15 minutos: aplazarlo al día siguiente lo volvía inútil. Ya tiene su
    // propio límite (auth-limits.ts: 40 al día para todo SOMA).
    if (!access && this.sentToday >= 100) {
      await this.db.query(
        `UPDATE notification_deliveries SET state='queued',attempts=attempts-1,lease_until=NULL,
        next_attempt_at=((NOW() AT TIME ZONE 'America/Guayaquil')::date+1+TIME '09:00') AT TIME ZONE 'America/Guayaquil',
        error='Aplazado por límite diario' WHERE id=$1`,
        [message.id],
      );
      return;
    }
    const payout = await this.db.query(
      `SELECT p.id FROM notification_logs n JOIN annual_closeout_payouts p ON p.id=n.closeout_payout_id
      WHERE n.delivery_id=$1 AND p.reversed_at IS NOT NULL
      UNION ALL SELECT n.id FROM notification_logs n WHERE n.delivery_id=$1 AND n.receipt_key LIKE 'voucher:%'
        AND NOT EXISTS (SELECT 1 FROM vouchers v WHERE v.id::text=split_part(n.receipt_key,':',2)) LIMIT 1`,
      [message.id],
    );
    if (
      payout.rows.length ||
      (message.shouldSend && !(await message.shouldSend()))
    ) {
      await this.finish(
        message,
        false,
        'Entrega revertida antes del envío',
        null,
        true,
      );
      return;
    }
    let result: { success: boolean; error?: string; id?: string | null };
    let terminal = false;
    try {
      const previous =
        job.attempts > 1
          ? await this.whatsapp.findRecentAcceptedMessage(
              message.phone,
              message.text,
              new Date(job.created_at).getTime(),
            )
          : null;
      if (previous) result = { success: true, id: previous.id };
      else if (!(await this.whatsapp.numberExists(message.phone))) {
        result = {
          success: false,
          error: 'El número no está registrado en WhatsApp',
        };
        terminal = true;
      } else
        result = message.media
          ? await this.whatsapp.sendMediaWithResult(
              message.phone,
              message.text,
              message.media,
            )
          : await this.whatsapp.sendTextWithResult(message.phone, message.text);
    } catch (cause) {
      result = {
        success: false,
        error: cause instanceof Error ? cause.message : String(cause),
      };
    }
    // A bookkeeping failure after acceptance must never turn into a resend.
    await this.finish(
      message,
      result.success,
      result.error,
      result.id,
      terminal,
    );
  }

  private async finish(
    message: Message,
    success: boolean,
    error?: string,
    providerId?: string | null,
    terminal = false,
  ) {
    const completed = await this.db.query(
      `UPDATE notification_deliveries SET state=CASE WHEN $2 THEN 'accepted'
        WHEN $5 AND $3='Entrega revertida antes del envío' THEN 'cancelled' WHEN $5 OR attempts>=5 THEN 'review' ELSE 'retry' END,provider_message_id=coalesce($4,provider_message_id),
        error=$3,lease_until=NULL,accepted_at=CASE WHEN $2 THEN coalesce(accepted_at,NOW()) ELSE accepted_at END,
        next_attempt_at=NOW()+(LEAST(3600,60*power(2,attempts)) * INTERVAL '1 second') WHERE id=$1 AND state NOT IN ('accepted','delivered','read') RETURNING state`,
      [message.id, success, error || null, providerId || null, terminal],
    );
    if (!completed.rows.length) return;
    const finalFailure = terminal || completed.rows[0].state === 'review';
    await this.db.query(
      `UPDATE notification_logs SET status=$2,error=$3,
      sent_at=CASE WHEN $4 THEN coalesce(sent_at,NOW()) ELSE sent_at END WHERE delivery_id=$1`,
      [
        message.id,
        success ? 'sent' : finalFailure ? 'failed' : 'queued',
        error || null,
        success,
      ],
    );
    await this.db.query(
      `UPDATE personal_reminder_deliveries SET status=$2,
      sent_at=CASE WHEN $3 THEN coalesce(sent_at,NOW()) ELSE sent_at END WHERE notification_log_id IN
      (SELECT id FROM notification_logs WHERE delivery_id=$1)`,
      [
        message.id,
        success ? 'sent' : finalFailure ? 'failed' : 'queued',
        success,
      ],
    );
    await this.db.query(
      `UPDATE annual_closeout_delivery_attempts SET status=$2,error=$3,completed_at=NOW()
      WHERE id IN (SELECT DISTINCT ON (a.payout_id) a.id FROM annual_closeout_delivery_attempts a
        JOIN notification_logs n ON n.closeout_payout_id=a.payout_id WHERE n.delivery_id=$1 ORDER BY a.payout_id,a.created_at DESC)`,
      [message.id, success ? 'sent' : 'failed', error || null],
    );
    if (success) {
      this.sentToday++;
      this.consecutiveFailures = 0;
    } else if (++this.consecutiveFailures >= 5) {
      this.pausedUntil = Date.now() + 600000;
      this.consecutiveFailures = 0;
    }
    // Preserve accepted result even if a caller's secondary bookkeeping fails.
    try {
      if (success || terminal || completed.rows[0]?.state === 'review')
        await message.onResult(success, error);
    } catch (cause) {
      this.logger.error(
        'Falló el registro complementario de una entrega',
        cause,
      );
    }
    if (providerId)
      await this.syncProviderStatus(providerId).catch((cause) =>
        this.logger.error('Acuse pendiente de reconciliación', cause),
      );
  }

  async recordProviderStatus(messageId: string, status: string): Promise<void> {
    const level =
      status === 'READ' || status === 'PLAYED'
        ? 3
        : status === 'DELIVERY_ACK'
          ? 2
          : status === 'SERVER_ACK'
            ? 1
            : 0;
    await this.db.query(
      `INSERT INTO whatsapp_delivery_events(message_id,status,level) VALUES ($1,$2,$3)
      ON CONFLICT(message_id) DO UPDATE SET status=EXCLUDED.status,level=EXCLUDED.level,event_at=NOW()
      WHERE whatsapp_delivery_events.level<=EXCLUDED.level`,
      [messageId, status, level],
    );
    await this.syncProviderStatus(messageId);
  }
  private async syncProviderStatus(messageId: string) {
    await this.db.query(
      `UPDATE notification_deliveries d SET state=CASE WHEN e.level>=3 THEN 'read' WHEN e.level>=2 THEN 'delivered' ELSE d.state END,
      delivered_at=CASE WHEN e.level>=2 THEN coalesce(d.delivered_at,e.event_at) ELSE d.delivered_at END,
      read_at=CASE WHEN e.level>=3 THEN coalesce(d.read_at,e.event_at) ELSE d.read_at END,
      error=CASE WHEN e.status='ERROR' AND d.delivered_at IS NULL THEN 'El proveedor notificó un error de entrega' ELSE d.error END
      FROM whatsapp_delivery_events e WHERE d.provider_message_id=e.message_id AND e.message_id=$1`,
      [messageId],
    );
  }
  getQueueSize() {
    return this.queue.length;
  }
}
