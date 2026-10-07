import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'crypto';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from './notification-queue.service';

@Injectable()
export class OperationalMonitorService {
  private readonly logger = new Logger(OperationalMonitorService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly queue: NotificationQueueService,
  ) {}
  @Cron('*/10 * * * *', { name: 'receipt-message-operational-alerts' })
  async monitor(): Promise<void> {
    try {
      const result = await this.db
        .query(`SELECT 'comprobante' AS kind,id::text AS id FROM whatsapp_receipt_intakes
        WHERE processed_at IS NULL AND voucher_id IS NULL AND dismissed_at IS NULL AND received_at<NOW()-INTERVAL '10 minutes'
        UNION ALL SELECT 'confirmación',voucher_id::text FROM receipt_notification_outbox WHERE completed_at IS NULL AND attempts>=5
        UNION ALL SELECT 'mensaje',id::text FROM notification_deliveries WHERE state='review'
        UNION ALL SELECT 'programación',group_id::text || ':' || run_day::text FROM notification_automation_runs
          WHERE run_day=(NOW() AT TIME ZONE 'America/Guayaquil')::date AND state IN ('failed','simulated')
        ORDER BY kind,id LIMIT 50`);
      if (!result.rows.length || !process.env.ADMIN_WHATSAPP_PHONE) return;
      const day = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Guayaquil',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const fingerprint = createHash('sha256')
        .update(JSON.stringify(result.rows))
        .digest('hex');
      const summary = (result.rows as Array<{ kind: string; id: string }>)
        .map((row) => `${row.kind}: ${row.id}`)
        .join('\n');
      const text = `*SOMA · Atención operativa*\nHay comprobantes o avisos pendientes de resolver.\n${summary}\nRevisa la bandeja antes de volver a registrar pagos o enviar mensajes.`;
      const log = await this.db.query(
        `INSERT INTO notification_logs(phone,category,subtype,message,status,receipt_key)
        VALUES ($1,'custom','operational_alert',$2,'queued',$3)
        ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
        [
          process.env.ADMIN_WHATSAPP_PHONE,
          text,
          `monitor:${day}:${fingerprint}`,
        ],
      );
      if (log.rows.length)
        await this.queue.enqueue(
          process.env.ADMIN_WHATSAPP_PHONE,
          text,
          async () => {},
          { priority: 'high', logIds: [(log.rows[0] as { id: string }).id] },
        );
    } catch (cause) {
      this.logger.error('No se pudo supervisar comprobantes y avisos', cause);
    }
  }
}
