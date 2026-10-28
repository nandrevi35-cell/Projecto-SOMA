import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from './notification-queue.service';
import { NotificationRecipientDto } from './dto/notifications.dto';

@Injectable()
export class NotificationsService {
    constructor(
        private db: DatabaseService,
        private queue: NotificationQueueService,
    ) { }

    async sendBatch(groupId: string, recipients: NotificationRecipientDto[], dryRun: boolean) {
        const logs = [];
        // Solo IDs UUID válidos (evita que un id malformado rompa el INSERT del lote).
        const isUuid = (v: any) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
        for (const r of recipients) {
            try {
                const status = dryRun ? 'simulated' : 'queued';
                const userId = isUuid(r.userId) ? r.userId : null;
                const res = await this.db.query(
                    `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, period, message, status)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
                    [groupId, userId, r.name, r.phone, r.category, r.period || null, r.message, status]
                );
                const log = res.rows[0];
                logs.push(log);

                if (!dryRun) {
                    void this.queue.enqueue(r.phone, r.message, async (success, error) => {
                        await this.db.query(
                            `UPDATE notification_logs SET status = $1, error = $2, sent_at = NOW() WHERE id = $3`,
                            [success ? 'sent' : 'failed', error || null, log.id]
                        );
                    }, { logIds: [log.id] });
                }
            } catch (err) {
                console.error(`[sendBatch] Falló el recipient ${r.name} (${r.phone}):`, err);
            }
        }
        return logs;
    }

    async getLogs(groupId: string, period?: string, category?: string) {
        const conditions = ['group_id = $1'];
        const params: any[] = [groupId];
        if (period) {
            params.push(period);
            conditions.push(`period = $${params.length}`);
        }
        if (category) {
            params.push(category);
            conditions.push(`category = $${params.length}`);
        }
        const res = await this.db.query(
            `SELECT notification_logs.*, d.state AS delivery_state,d.provider_message_id,d.delivered_at,d.read_at FROM notification_logs LEFT JOIN notification_deliveries d ON d.id=notification_logs.delivery_id WHERE ${conditions.join(' AND ')} ORDER BY notification_logs.created_at DESC LIMIT 200`,
            params
        );
        return res.rows;
    }

    getQueueSize() {
        return this.queue.getQueueSize();
    }
}
