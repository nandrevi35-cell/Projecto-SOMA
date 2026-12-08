import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { fromCents } from '../common/money';
import { rowsOf } from '../capital/group-cash';
import { openGroupSql } from '../groups/group-closed';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import { ecuadorToday } from '../notifications/birthday.service';
import { MONTHS_ES, summaryMonthFor } from '../notifications/group-chat';
import { SCHEDULED_FROM_MINUTES, ecuadorMinutes, privateMessagesDone } from '../notifications/group-chat.service';
import { greetingFields, groupByPhone, loadNoticeRecipients, type NoticeRecipient } from '../messaging/recipients';
import { LAST_LOAN_MONTH, type MemberSuggestion } from './loan-suggestions';
import { LoanSuggestionsService, loanSuggestionsConfig, type GroupRow } from './loan-suggestions.service';
import {
    buildLoanSuggestionFamilyMessage,
    buildLoanSuggestionMessage,
    buildLoanSuggestionTestMessage,
    type SuggestionTextInput,
} from './loan-suggestion-message';

/** Tras 2 sugerencias seguidas sin pedir nada, no se le vuelve a escribir en el ciclo. */
export const IGNORED_LIMIT = 2;

const KEY_PREFIX = 'loan-suggestion:';

/** Lo que dice el mensaje para un socio con sugerencia (su primera opción). */
export function suggestionText(m: MemberSuggestion, thresholdPercent: number): SuggestionTextInput {
    const option = m.options[0];
    return {
        attributed: fromCents(m.attributedCents),
        goal: fromCents(m.goalCents),
        own: fromCents(m.ownPaidCents + m.ownPendingCents),
        gap: fromCents(m.gapCents),
        thresholdPercent,
        option: { amount: fromCents(option.amountCents), termMonths: option.termMonths, interest: fromCents(option.interestCents), reachesGoal: option.reachesGoal },
        payoutIfReach: m.payoutIfReach,
        payoutIfNot: m.payoutIfNot,
    };
}

/**
 * WhatsApp mensual de las sugerencias de préstamo (docs/sugerencias-de-prestamo.md §6). Opt-in
 * por grupo (`modules_config.loanSuggestions`), nace en prueba (UN mensaje a la administración).
 * Reloj REAL de Ecuador, nunca TimeService: son envíos. Sale el día siguiente al día de pago
 * (hasta 2 días tarde), de enero a noviembre, después de la corrida diaria del grupo; una vez
 * por socio y mes (clave en `notification_logs.receipt_key`). Un grupo cerrado (groups/group-closed.ts) no envía.
 */
@Injectable()
export class LoanSuggestionNotifierService {
    private readonly logger = new Logger(LoanSuggestionNotifierService.name);
    private running = false;

    constructor(
        private readonly db: DatabaseService,
        private readonly suggestions: LoanSuggestionsService,
        @Optional() private readonly queue?: NotificationQueueService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    @Cron('*/10 8-19 * * *', { name: 'loan-suggestions', timeZone: 'America/Guayaquil' })
    async runScheduled(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            const sent = await this.runAll();
            if (sent) this.logger.log(`Sugerencias de préstamo: ${sent} mensajes`);
        } catch (error) {
            this.logger.error(`Sugerencias de préstamo: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
            this.running = false;
        }
    }

    async runAll(now = new Date()): Promise<number> {
        const res = await this.db.query(
            `SELECT g.id, g.name, g.slug, g.cycle_year, g.capital_books, g.modules_config, g.annual_rules
               FROM savings_groups g
              WHERE g.modules_config->'loanSuggestions'->>'enabled' = 'true' AND ${openGroupSql('g')}`);
        let sent = 0;
        for (const group of rowsOf<GroupRow>(res)) {
            try {
                sent += await this.runGroup(group, now);
            } catch (error) {
                this.logger.error(`Sugerencias de préstamo ${group.name}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return sent;
    }

    /** Mes del ciclo cuyo aviso toca hoy (día siguiente al día de pago), o null. */
    static dueMonth(group: GroupRow, now: Date): string | null {
        if (ecuadorMinutes(now) < SCHEDULED_FROM_MINUTES) return null;
        const fees = (group.modules_config as { fees?: { paymentDayOfMonth?: unknown } } | null)?.fees;
        const day = Number(fees?.paymentDayOfMonth);
        const payDay = Number.isInteger(day) && day >= 1 && day <= 31 ? day : 15;
        const month = summaryMonthFor(ecuadorToday(now), Number(group.cycle_year), payDay);
        if (!month || month.month0 > LAST_LOAN_MONTH) return null;
        return `${month.year}-${String(month.month0 + 1).padStart(2, '0')}`;
    }

    async runGroup(group: GroupRow, now: Date): Promise<number> {
        const config = loanSuggestionsConfig(group.modules_config);
        if (!config.enabled || !this.queue) return 0;
        const period = LoanSuggestionNotifierService.dueMonth(group, now);
        if (!period) return 0;
        const mode = config.test ? 'test' : 'live';
        const testKey = `${KEY_PREFIX}test:${group.id}:${period}`;
        if (config.test && await this.sentKeys([testKey]).then((s) => s.size > 0)) return 0;
        if (!(await privateMessagesDone(this.db, group.id, KEY_PREFIX))) return 0;

        // El cálculo usa el reloj REAL (es un envío): el plazo que se ofrece es el de hoy.
        const projection = await this.suggestions.project(group, now);
        const result = projection.result;
        if (!result) return 0;
        const suggested = result.members.filter((m) => m.suggested && m.options.length);
        const monthName = MONTHS_ES[Number(period.slice(5, 7)) - 1];

        if (mode === 'test') {
            const target = await adminTarget(this.adminChannel);
            if (!target) return 0;
            const [first] = suggested;
            const text = buildLoanSuggestionTestMessage({
                groupName: group.name,
                monthName,
                people: suggested.map((m) => ({ name: m.fullName, amount: fromCents(m.options[0].amountCents), termMonths: m.options[0].termMonths })),
                example: first ? buildLoanSuggestionMessage({ firstName: first.firstName, groupName: group.name, ...suggestionText(first, result.thresholdPercent) }) : null,
            });
            return (await this.sendMany(target, text, group.id, [{ key: testKey, userId: null, memberName: 'Administración (prueba)' }])) ? 1 : 0;
        }

        const ignored = await this.ignoredUsers(group.id, suggested.map((m) => m.userId), period);
        const people = suggested.filter((m) => !ignored.has(m.userId));
        if (!people.length) return 0;
        const contacts = await loadNoticeRecipients(this.db, group.id, people.map((m) => m.userId));
        const items: Array<{ reader: NoticeRecipient; key: string; member: MemberSuggestion }> = [];
        for (const member of people) {
            for (const reader of contacts.get(member.userId) ?? []) {
                items.push({ reader, member, key: `${KEY_PREFIX}live:${group.id}:${member.userId}:${period}${reader.route === 'head' ? ':head' : ''}` });
            }
        }
        const done = await this.sentKeys(items.map((i) => i.key));
        let sent = 0;
        for (const batch of groupByPhone(items.filter((i) => !done.has(i.key)))) {
            const [only] = batch.items;
            const text = batch.items.length === 1
                ? buildLoanSuggestionMessage({ ...greetingFields(only.reader), groupName: group.name, ...suggestionText(only.member, result.thresholdPercent) })
                : buildLoanSuggestionFamilyMessage({
                    recipientName: batch.recipientFirstName,
                    groupName: group.name,
                    entries: batch.items.map((i) => ({
                        firstName: i.reader.isSoma ? 'SOMA' : i.member.firstName,
                        isReader: i.reader.route === 'own' && !i.reader.isSoma,
                        ...suggestionText(i.member, result.thresholdPercent),
                    })),
                });
            if (await this.sendMany(batch.phone, text, group.id, batch.items.map((i) => ({ key: i.key, userId: i.member.userId, memberName: i.member.firstName })))) sent++;
        }
        return sent;
    }

    /**
     * Socios que ya recibieron IGNORED_LIMIT sugerencias seguidas (meses anteriores a `period`)
     * y no pidieron ningún préstamo desde la más antigua de ellas: no se les vuelve a escribir.
     */
    private async ignoredUsers(groupId: string, userIds: string[], period: string): Promise<Set<string>> {
        if (!userIds.length) return new Set();
        const res = await this.db.query(
            `WITH sent AS (
                SELECT user_id, split_part(receipt_key, ':', 5) AS period, MIN(created_at) AS at
                  FROM notification_logs
                 WHERE group_id = $1 AND user_id = ANY($2::uuid[]) AND receipt_key LIKE 'loan-suggestion:live:%'
                   AND split_part(receipt_key, ':', 5) < $3
                 GROUP BY 1, 2
             ), ranked AS (
                SELECT user_id, at, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY period DESC) AS n FROM sent
             )
             SELECT r.user_id
               FROM ranked r
              WHERE r.n = $4
                AND NOT EXISTS (SELECT 1 FROM loan_requests q WHERE q.group_id = $1 AND q.user_id = r.user_id AND q.created_at >= r.at)
                AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.group_id = $1 AND l.user_id = r.user_id AND l.created_at >= r.at)`,
            [groupId, userIds, period, IGNORED_LIMIT]);
        return new Set(rowsOf<{ user_id: string }>(res).map((r) => r.user_id));
    }

    private async sentKeys(keys: string[]): Promise<Set<string>> {
        if (!keys.length) return new Set();
        const res = await this.db.query('SELECT receipt_key FROM notification_logs WHERE receipt_key = ANY($1::text[])', [keys]);
        return new Set(rowsOf<{ receipt_key: string }>(res).map((r) => r.receipt_key));
    }

    /** Un WhatsApp que cubre varios avisos: cada uno con su fila y su clave (nunca se repite). */
    private async sendMany(phone: string, text: string, groupId: string, parts: Array<{ key: string; userId: string | null; memberName: string }>): Promise<boolean> {
        if (!this.queue) return false;
        const logIds: string[] = [];
        for (const part of parts) {
            const log = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
                 VALUES ($1, $2, $3, $4, 'custom', 'loan_suggestion', $5, 'queued', $6)
                 ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
                 RETURNING id`,
                [groupId, part.userId, part.memberName, phone, text, part.key]);
            if (log.rows.length) logIds.push((log.rows[0] as { id: string }).id);
        }
        if (!logIds.length) return false;
        await this.queue.enqueue(phone, text, async () => { }, { logIds });
        return true;
    }
}
