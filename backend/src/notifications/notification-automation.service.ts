import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { TimeService } from '../time/time.service';
import { NotificationQueueService } from './notification-queue.service';
import { checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, buildFineBreakdownLine, ChargeLike } from './fine-utils';
import { buildConsolidatedMessage, DebtLine } from './message-builder';

const getTypeLabel = (type: string): string => {
    switch (type) {
        case 'fee': case 'Cuota': return 'Aporte';
        case 'agasajo': case 'Agasajo': return 'Agasajo';
        case 'adminFee': case 'admin_fee': case 'Gestión': return 'Gestión';
        case 'loan_payment': return 'Préstamo';
        default: return type;
    }
};

const formatDueDateInfo = (dueDate: string | Date | null): string => {
    if (!dueDate) return '';
    const d = new Date(dueDate);
    if (isNaN(d.getTime())) return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return ` *(Límite: ${dd}/${mm}/${d.getFullYear()})*`;
};

export interface AutomationConfig {
    group_id: string;
    enabled: boolean;
    day1_reminder_enabled: boolean;
    day15_reminder_enabled: boolean;
    fine_notice_enabled: boolean;
    fine_notice_interval_days: number;
    dry_run: boolean;
}

@Injectable()
export class NotificationAutomationService {
    private readonly logger = new Logger(NotificationAutomationService.name);

    constructor(
        private db: DatabaseService,
        private time: TimeService,
        private queue: NotificationQueueService,
    ) { }

    @Cron('0 9 * * *', { name: 'notifications-daily-automation' })
    async handleDailyCron() {
        this.logger.log('Running daily notification automation check...');
        const res = await this.db.query(`SELECT * FROM notification_automation_config WHERE enabled = true`);
        for (const config of res.rows as AutomationConfig[]) {
            try {
                await this.evaluateGroup(config.group_id, config);
            } catch (err) {
                this.logger.error(`Automation failed for group ${config.group_id}:`, err);
            }
        }
    }

    async getConfig(groupId: string): Promise<AutomationConfig> {
        const res = await this.db.query(`SELECT * FROM notification_automation_config WHERE group_id = $1`, [groupId]);
        if (res.rows.length > 0) return res.rows[0];
        const inserted = await this.db.query(
            `INSERT INTO notification_automation_config (group_id) VALUES ($1) RETURNING *`,
            [groupId]
        );
        return inserted.rows[0];
    }

    async updateConfig(groupId: string, patch: Partial<AutomationConfig>) {
        await this.getConfig(groupId); // ensure row exists
        const fields = ['enabled', 'day1_reminder_enabled', 'day15_reminder_enabled', 'fine_notice_enabled', 'fine_notice_interval_days', 'dry_run'];
        const updates: string[] = [];
        const params: any[] = [];
        fields.forEach((f) => {
            if (patch[f as keyof AutomationConfig] !== undefined) {
                params.push(patch[f as keyof AutomationConfig]);
                updates.push(`${f} = $${params.length}`);
            }
        });
        if (updates.length === 0) return this.getConfig(groupId);
        params.push(groupId);
        const res = await this.db.query(
            `UPDATE notification_automation_config SET ${updates.join(', ')}, updated_at = NOW() WHERE group_id = $${params.length} RETURNING *`,
            params
        );
        return res.rows[0];
    }

    /** Corre la evaluación de un grupo ahora mismo (botón "Ejecutar ahora" o el cron diario). */
    async runNow(groupId: string) {
        const config = await this.getConfig(groupId);
        return this.evaluateGroup(groupId, config);
    }

    private async evaluateGroup(groupId: string, config: AutomationConfig) {
        const currentTime = this.time.now();
        const dayOfMonth = currentTime.getDate();
        const currentMonthKey = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;
        const includePaymentBlock = (config.day1_reminder_enabled && dayOfMonth === 1) || (config.day15_reminder_enabled && dayOfMonth === 15);

        const groupRes = await this.db.query(`SELECT modules_config FROM savings_groups WHERE id = $1`, [groupId]);
        if (groupRes.rows.length === 0) return { evaluated: 0, sent: 0 };
        const groupConfig = groupRes.rows[0].modules_config || {};

        const chargesRes = await this.db.query(
            `SELECT c.id, c.user_id, c.type, c.amount, c.paid_amount, c.due_date, c.period, c.status, c.notes, c.loan_id,
                    u.first_name, u.telefono,
                    l.amount as loan_amount, l.interest_rate as loan_interest_rate
             FROM charges c
             JOIN users u ON u.id = c.user_id
             LEFT JOIN loans l ON l.id = c.loan_id
             WHERE c.group_id = $1 AND c.status != 'paid' AND c.period <= $2`,
            [groupId, currentMonthKey]
        );

        const byUser = new Map<string, any[]>();
        for (const c of chargesRes.rows) {
            const pending = Number(c.amount) - Number(c.paid_amount || 0);
            if (pending <= 0) continue;
            if (!byUser.has(c.user_id)) byUser.set(c.user_id, []);
            byUser.get(c.user_id)!.push(c);
        }

        let sent = 0;

        for (const [userId, charges] of byUser) {
            const paymentItems: DebtLine[] = [];
            const fineItemsToday: DebtLine[] = [];

            for (const c of charges) {
                const chargeLike: ChargeLike = { type: c.type, status: c.status, due_date: c.due_date };
                const pending = Number(c.amount) - Number(c.paid_amount || 0);
                const isOverdue = checkOverdue(chargeLike, currentTime);

                if (!isOverdue) {
                    paymentItems.push({
                        concept: getTypeLabel(c.type),
                        pending,
                        fine: 0,
                        dueDateInfo: formatDueDateInfo(c.due_date),
                    });
                    continue;
                }

                let base = Number(c.amount);
                if (c.type === 'loan_payment' && c.loan_amount && Number(c.loan_amount) > 0) {
                    base = Number(c.loan_amount) * (Number(c.loan_interest_rate) / 100);
                }
                const days = calculateDaysOverdue(new Date(c.due_date), currentTime);
                const fineConfig = getFineConfig(c.type, groupConfig);
                const fine = calculateFineFromDays(base, days, fineConfig);

                if (fine <= 0) {
                    paymentItems.push({
                        concept: getTypeLabel(c.type),
                        pending,
                        fine: 0,
                        dueDateInfo: formatDueDateInfo(c.due_date),
                    });
                    continue;
                }

                const intervalDays = Math.max(1, config.fine_notice_interval_days || 1);
                const shouldNotifyToday = (days - 1) % intervalDays === 0;
                if (config.fine_notice_enabled && shouldNotifyToday) {
                    fineItemsToday.push({
                        concept: getTypeLabel(c.type),
                        pending,
                        fine,
                        dueDateInfo: formatDueDateInfo(c.due_date),
                        breakdownLine: buildFineBreakdownLine(base, days, fineConfig, fine),
                    });
                }
            }

            const sendPaymentBlock = includePaymentBlock && paymentItems.length > 0;
            const sendFineBlock = fineItemsToday.length > 0;
            if (!sendPaymentBlock && !sendFineBlock) continue;

            // Evitar duplicados si el cron o "Ejecutar ahora" se disparan más de una vez el mismo día.
            const dayStart = new Date(currentTime.getFullYear(), currentTime.getMonth(), currentTime.getDate());
            const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
            const dupRes = await this.db.query(
                `SELECT 1 FROM notification_logs WHERE group_id = $1 AND user_id = $2 AND category = 'consolidated' AND created_at >= $3 AND created_at < $4 LIMIT 1`,
                [groupId, userId, dayStart, dayEnd]
            );
            if (dupRes.rows.length > 0) continue;

            const memberRes = await this.db.query(`SELECT first_name, telefono FROM users WHERE id = $1`, [userId]);
            if (memberRes.rows.length === 0) continue;
            const member = memberRes.rows[0];
            const phone = member.telefono || '';
            const seed = userId.split('').reduce((acc: number, ch: string) => acc + ch.charCodeAt(0), 0) + currentTime.getDate();

            const message = buildConsolidatedMessage(
                member.first_name || 'Socio',
                sendPaymentBlock ? paymentItems : [],
                sendFineBlock ? fineItemsToday : [],
                seed,
            );

            const status = config.dry_run ? 'simulated' : 'queued';
            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, period, message, status)
                 VALUES ($1, $2, $3, $4, 'consolidated', $5, $6, $7) RETURNING id`,
                [groupId, userId, member.first_name || 'Socio', phone, currentMonthKey, message, status]
            );
            const logId = logRes.rows[0].id;

            if (!config.dry_run && phone) {
                this.queue.enqueue(phone, message, async (success, error) => {
                    await this.db.query(
                        `UPDATE notification_logs SET status = $1, error = $2, sent_at = NOW() WHERE id = $3`,
                        [success ? 'sent' : 'failed', error || null, logId]
                    );
                });
            }
            sent++;
        }

        this.logger.log(`Automation evaluated group ${groupId}: ${byUser.size} members with debt, ${sent} notifications ${config.dry_run ? 'simulated' : 'queued'}.`);
        return { evaluated: byUser.size, sent };
    }
}
