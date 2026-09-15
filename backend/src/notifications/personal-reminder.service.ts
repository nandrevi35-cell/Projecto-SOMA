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

export function formatEcuadorDateOnly(value: string | Date): string {
  const raw = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  const [year, month, day] = raw.split('-').map(Number);
  if (![year, month, day].every(Number.isFinite)) return raw;
  // El mediodía UTC mantiene la misma fecha en Ecuador y evita que "YYYY-MM-DD"
  // se muestre como el día anterior al ser interpretado como medianoche UTC.
  return new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil' })
    .format(new Date(Date.UTC(year, month - 1, day, 12)));
}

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

  private ecuadorDateKey(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
  }

  async sendDueReminders(): Promise<number> {
    const today = this.ecuadorDateKey();
    // Repara estados derivados si el envío sí quedó registrado pero el callback se
    // interrumpió antes de actualizar la tabla específica de recordatorios.
    await this.db.query(`
      UPDATE personal_reminder_deliveries d
      SET status = l.status, sent_at = CASE WHEN l.status = 'sent' THEN COALESCE(d.sent_at, l.sent_at, NOW()) ELSE d.sent_at END
      FROM notification_logs l
      WHERE d.notification_log_id = l.id AND l.status IN ('sent', 'failed') AND d.status <> l.status
    `);
    const candidates = await this.db.query(`
      SELECT p.user_id, u.first_name, u.second_name, u.second_last_name, u.telefono AS phone,
             'obligation' AS source_type, o.id AS source_id, o.description, NULL::text AS borrower_name,
             o.amount, o.due_on::text AS due_on
      FROM personal_obligations o
      JOIN personal_profiles p ON p.user_id = o.user_id AND p.is_active
      JOIN users u ON u.id = p.user_id
      WHERE o.is_active AND o.kind = 'expense'
        AND ((EXTRACT(DAY FROM $1::date) = 1
          AND o.due_on < (date_trunc('month', $1::date) + INTERVAL '1 month')::date)
          OR o.due_on = $1::date
          OR (o.due_on < $1::date AND o.remind_after IS NOT NULL AND o.remind_after <= NOW()))
        AND (o.remind_after IS NULL OR o.remind_after <= NOW()) AND NULLIF(TRIM(u.telefono), '') IS NOT NULL
      UNION ALL
      SELECT p.user_id, u.first_name, u.second_name, u.second_last_name, u.telefono AS phone,
             'loan' AS source_type, l.id AS source_id,
             COALESCE(NULLIF(TRIM(l.description), ''), 'Préstamo personal') AS description,
             l.borrower_name,
             l.outstanding_amount AS amount, l.reminder_on::text AS due_on
      FROM personal_loans l
      JOIN personal_profiles p ON p.user_id = l.user_id AND p.is_active
      JOIN users u ON u.id = p.user_id
      WHERE l.status = 'active' AND l.lent_on <= $1::date
        AND (l.reminder_on IS NULL OR l.reminder_on <= $1::date)
        AND (EXTRACT(DAY FROM $1::date) IN (10, 20)
          OR $1::date = (date_trunc('month', $1::date) + INTERVAL '1 month - 1 day')::date)
        AND l.outstanding_amount > 0 AND NULLIF(TRIM(u.telefono), '') IS NOT NULL
      ORDER BY due_on, description
    `, [today]) as { rows: ReminderCandidate[] };

    const claimedRows: Array<{ row: ReminderCandidate; deliveryId: string }> = [];
    let enqueued = 0;
    for (const row of candidates.rows) {
      const claimed = await this.db.query(`
        INSERT INTO personal_reminder_deliveries (user_id, source_type, source_id, reminder_date)
        VALUES ($1, $2, $3, $4::date)
        ON CONFLICT (user_id, source_type, source_id, reminder_date, channel) DO UPDATE
          SET status = 'queued', notification_log_id = NULL, sent_at = NULL, created_at = NOW()
          WHERE personal_reminder_deliveries.status = 'failed'
        RETURNING id
      `, [row.user_id, row.source_type, row.source_id, today]);
      if (!claimed.rows[0]) continue;

      claimedRows.push({ row, deliveryId: claimed.rows[0].id });
    }

    const byOwner = new Map<string, Array<{ row: ReminderCandidate; deliveryId: string }>>();
    for (const item of claimedRows) byOwner.set(item.row.user_id, [...(byOwner.get(item.row.user_id) || []), item]);
    for (const items of byOwner.values()) {
      let createdLogId: string | undefined;
      try {
        const first = items[0].row;
        const ownerName = [first.first_name, first.second_name, first.second_last_name].filter(Boolean).join(' ');
        const loanItems = items.filter(item => item.row.source_type === 'loan');
        const obligationItems = items.filter(item => item.row.source_type === 'obligation');
        const monthly = today.endsWith('-01');
        const payableHeading = monthly ? 'Resumen de próximos pagos del mes y pagos vencidos' : 'Pagos que vencen hoy o tienen un recordatorio pospuesto para ahora';
        const payableScope = monthly ? 'Incluye el próximo vencimiento pendiente de cada obligación; las siguientes repeticiones todavía no están incluidas.' : 'Incluye únicamente los pagos que requieren recordatorio hoy.';
        const lines = [
          ...loanItems.map(({ row }) => `• Cobrar a: ${row.borrower_name || 'persona registrada'} — ${row.description} — Saldo: $${Number(row.amount).toFixed(2)}`),
          ...obligationItems.map(({ row }) => `• Pagar: ${row.description} — $${Number(row.amount).toFixed(2)} — Vencimiento: ${formatEcuadorDateOnly(row.due_on)}`),
        ];
        const total = loanItems.reduce((sum, item) => sum + Number(item.row.amount), 0);
        const payableTotal = obligationItems.reduce((sum, item) => sum + Number(item.row.amount), 0);
        const message = loanItems.length && obligationItems.length
          ? `Hola ${ownerName}. Resumen de gestión personal:\n\nValores por cobrar:\n${lines.slice(0, loanItems.length).join('\n')}\nTotal por cobrar: $${total.toFixed(2)}.\n\n${payableHeading}:\n${lines.slice(loanItems.length).join('\n')}\nTotal de pagos incluidos: $${payableTotal.toFixed(2)}.\n${payableScope}\n\nRevisa SOMA para registrar abonos y confirmar pagos.`
          : loanItems.length
            ? `Hola ${ownerName}. Recordatorio de saldos pendientes por cobrar (${loanItems.length}):\n${lines.join('\n')}\nTotal por cobrar: $${total.toFixed(2)}. Revisa SOMA para registrar abonos.`
            : `Hola ${ownerName}. ${payableHeading} (${obligationItems.length}):\n${lines.join('\n')}\nTotal de pagos incluidos: $${payableTotal.toFixed(2)}.\n${payableScope}\nRevisa SOMA para confirmarlos cuando los hayas realizado.`;

        const log = await this.db.query(`
          INSERT INTO notification_logs (user_id, member_name, phone, category, subtype, message, status)
          VALUES ($1, $2, $3, 'personal_reminder', $4, $5, 'queued') RETURNING id
        `, [first.user_id, ownerName, first.phone, loanItems.length && obligationItems.length ? 'combined_summary' : loanItems.length ? 'receivables_summary' : monthly ? 'payables_monthly' : 'payables_due', message]);
        const logId = log.rows[0]?.id;
        if (!logId) throw new Error('No se pudo crear el registro de notificación personal');
        createdLogId = logId;
        for (const item of items) await this.db.query('UPDATE personal_reminder_deliveries SET notification_log_id = $1 WHERE id = $2', [logId, item.deliveryId]);
        this.queue.enqueue(first.phone, message, async (success, error) => {
          const updates: Promise<unknown>[] = items.map(item => this.db.query(`UPDATE personal_reminder_deliveries SET status = $1, sent_at = CASE WHEN $3 THEN NOW() ELSE sent_at END WHERE id = $2`, [success ? 'sent' : 'failed', item.deliveryId, success]));
          if (success) {
            updates.push(...obligationItems.filter(({ row }) => row.due_on < today).map(item => this.db.query('UPDATE personal_obligations SET remind_after = NULL, updated_at = NOW() WHERE id = $1', [item.row.source_id])));
          }
          updates.push(this.db.query(`UPDATE notification_logs SET status = $1, error = $2, sent_at = CASE WHEN $3 THEN NOW() ELSE sent_at END WHERE id = $4`, [success ? 'sent' : 'failed', error || null, success, logId]));
          const results = await Promise.allSettled(updates);
          for (const result of results) if (result.status === 'rejected') this.logger.error('No se pudo actualizar el estado de un recordatorio personal', result.reason);
        });
        enqueued++;
      } catch (error) {
        // Libera únicamente reclamos que todavía no quedaron ligados a un log. Así el
        // cron puede reintentarlos y no quedan bloqueados por una falla intermedia.
        await Promise.allSettled(items.map(item => this.db.query('DELETE FROM personal_reminder_deliveries WHERE id = $1 AND notification_log_id IS NULL', [item.deliveryId])));
        if (createdLogId) {
          await Promise.allSettled([
            this.db.query("UPDATE notification_logs SET status = 'failed', error = 'No se pudo preparar el envío' WHERE id = $1", [createdLogId]),
            this.db.query("UPDATE personal_reminder_deliveries SET status = 'failed' WHERE notification_log_id = $1", [createdLogId]),
          ]);
        }
        this.logger.error(`No se pudo preparar el recordatorio personal de ${items[0].row.user_id}`, error as Error);
      }
    }
    if (enqueued) this.logger.log(`Encolados ${enqueued} recordatorios personales para sus titulares.`);
    return enqueued;
  }
}
