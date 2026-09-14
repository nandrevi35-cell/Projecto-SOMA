import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from './notification-queue.service';

type ReminderCandidate = {
  user_id: string;
  first_name: string;
  second_name: string | null;
  second_last_name: string | null;
  phone: string;
  source_type: 'obligation' | 'loan';
  source_id: string;
  description: string;
  borrower_name?: string;
  amount: number;
  due_on: string;
  outstanding_amount?: number;
};

/** Recordatorios de gestión personal: siempre se envían al titular de la gestión. */
@Injectable()
export class PersonalReminderService {
  private readonly logger = new Logger(PersonalReminderService.name);

  constructor(private readonly db: DatabaseService, private readonly queue: NotificationQueueService) {}

  @Cron('0 * * * *', { name: 'personal-whatsapp-reminders', timeZone: 'America/Guayaquil' })
  async handleHourlyCron(): Promise<void> {
    try {
      await this.sendDueReminders();
    } catch (error) {
      this.logger.error('No se pudieron procesar los recordatorios personales', error as Error);
    }
  }

  async sendDueReminders(): Promise<number> {
    const candidates = await this.db.query(`
      SELECT p.user_id, u.first_name, u.second_name, u.second_last_name, u.telefono AS phone,
             'obligation' AS source_type, o.id AS source_id, o.description, NULL::text AS borrower_name,
             o.amount, o.due_on::text AS due_on
      FROM personal_obligations o
      JOIN personal_profiles p ON p.user_id = o.user_id AND p.is_active
      JOIN users u ON u.id = p.user_id
      WHERE o.is_active AND o.kind = 'expense' AND o.due_on <= CURRENT_DATE
        AND (o.remind_after IS NULL OR o.remind_after <= NOW()) AND NULLIF(TRIM(u.telefono), '') IS NOT NULL
      UNION ALL
      SELECT p.user_id, u.first_name, u.second_name, u.second_last_name, u.telefono AS phone,
             'loan' AS source_type, l.id AS source_id, l.borrower_name,
             COALESCE(NULLIF(TRIM(l.description), ''), 'Préstamo a ' || l.borrower_name) AS description,
             l.outstanding_amount AS amount, l.reminder_on::text AS due_on
      FROM personal_loans l
      JOIN personal_profiles p ON p.user_id = l.user_id AND p.is_active
      JOIN users u ON u.id = p.user_id
      WHERE l.status = 'active' AND l.reminder_on IS NOT NULL AND l.reminder_on <= CURRENT_DATE
        AND l.outstanding_amount > 0 AND NULLIF(TRIM(u.telefono), '') IS NOT NULL
      ORDER BY due_on, description
    `) as { rows: ReminderCandidate[] };

    let enqueued = 0;
    for (const row of candidates.rows) {
      const claimed = await this.db.query(`
        INSERT INTO personal_reminder_deliveries (user_id, source_type, source_id, reminder_date)
        VALUES ($1, $2, $3, CURRENT_DATE)
        ON CONFLICT (user_id, source_type, source_id, reminder_date, channel) DO NOTHING
        RETURNING id
      `, [row.user_id, row.source_type, row.source_id]);
      if (!claimed.rows[0]) continue;

      const ownerName = [row.first_name, row.second_name, row.second_last_name].filter(Boolean).join(' ');
      const amount = Number(row.amount).toFixed(2);
      const date = new Date(row.due_on).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil' });
      const message = row.source_type === 'loan'
        ? `Hola ${ownerName}. Recordatorio de cobro. Debes cobrarle a: ${row.borrower_name || 'la persona registrada'}. Concepto: ${row.description}. Saldo pendiente: $${amount}. Recordatorio: ${date}. Revisa SOMA para registrar abonos.`
        : `Hola ${ownerName}. Tienes un pago pendiente: ${row.description} por $${amount}. Vencimiento: ${date}. Confírmalo en SOMA cuando lo hayas realizado.`;

      const log = await this.db.query(`
        INSERT INTO notification_logs (user_id, member_name, phone, category, subtype, message, status)
        VALUES ($1, $2, $3, 'personal_reminder', $4, $5, 'queued') RETURNING id
      `, [row.user_id, ownerName, row.phone, row.source_type, message]);
      const logId = log.rows[0]?.id;
      await this.db.query('UPDATE personal_reminder_deliveries SET notification_log_id = $1 WHERE id = $2', [logId, claimed.rows[0].id]);
      this.queue.enqueue(row.phone, message, async (success, error) => {
        await this.db.query(`UPDATE personal_reminder_deliveries SET status = $1, sent_at = CASE WHEN $3 THEN NOW() ELSE sent_at END WHERE id = $2`, [success ? 'sent' : 'failed', claimed.rows[0].id, success]);
        if (logId) await this.db.query(`UPDATE notification_logs SET status = $1, error = $2, sent_at = CASE WHEN $3 THEN NOW() ELSE sent_at END WHERE id = $4`, [success ? 'sent' : 'failed', error || null, success, logId]);
      });
      enqueued++;
    }
    if (enqueued) this.logger.log(`Encolados ${enqueued} recordatorios personales para sus titulares.`);
    return enqueued;
  }
}
