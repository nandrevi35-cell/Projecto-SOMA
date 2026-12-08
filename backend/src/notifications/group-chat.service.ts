import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { auditActorId } from '../common/audit-actor';
import { roundMoney } from '../common/money';
import { formatFullName } from '../common/member-name';
import { loadGroupCash } from '../capital/group-cash';
import { FAILED_MONTH_TYPES, failedMonths, failedMonthsLimit, type FailureCharge } from '../charges/failed-months';
import { NotificationQueueService } from './notification-queue.service';
import { AdminChannelService, adminTarget } from './admin-channel.service';
import { ecuadorToday } from './birthday.service';
import {
    buildGroupActivityMessage,
    buildGroupCollectionSummaryMessage,
    buildGroupLoansMessage,
    buildGroupMonthStartMessage,
    collectedByConcept,
    dueDayOf,
    ecuadorMidnightUtc,
    groupChatConfig,
    monthStartFor,
    summaryDate,
    summaryMonthFor,
    testWrap,
    type CollectedRow,
    type Defaulter,
    type GroupChatConfig,
    type NamedAmount,
} from './group-chat';
import { openGroupSql } from '../groups/group-closed';
import { payToFromConfig } from '../messaging/message-catalog';

interface GroupRow {
    id: string;
    name: string;
    cycle_year: number;
    modules_config: Record<string, unknown> | null;
    whatsapp_chat_jid: string | null;
    failed_months_limit: number | null;
}

type Kind = 'month' | 'summary' | 'loans' | 'activities';

/** Hora y minuto de Ecuador del reloj REAL. */
export const ecuadorMinutes = (now: Date): number => {
    const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .format(now).split(':').map(Number);
    return h * 60 + m;
};

/** Los mensajes programados salen desde las 9:30, después de la corrida de las 9:00. */
export const SCHEDULED_FROM_MINUTES = 9 * 60 + 30;

/**
 * ¿Ya salieron los mensajes privados del día? La corrida diaria del grupo terminó (si los
 * avisos están encendidos) y no queda en la cola nada de este grupo creado en las últimas
 * horas (salvo lo propio, `ownPrefix`). Así los mensajes que salen después de la corrida
 * (resumen al grupo, sugerencias de préstamo) no se mezclan con los recordatorios.
 */
export async function privateMessagesDone(db: DatabaseService, groupId: string, ownPrefix: string): Promise<boolean> {
    const automation = await db.query('SELECT enabled FROM notification_automation_config WHERE group_id = $1', [groupId]);
    if ((automation.rows[0] as { enabled?: boolean } | undefined)?.enabled) {
        const run = await db.query(
            `SELECT 1 FROM notification_automation_runs
              WHERE group_id = $1 AND kind = 'daily' AND state IN ('completed', 'simulated')
                AND run_day = (NOW() AT TIME ZONE 'America/Guayaquil')::date`,
            [groupId]);
        if (!run.rows.length) return false;
    }
    const pending = await db.query(
        `SELECT 1 FROM notification_logs n
           LEFT JOIN notification_deliveries d ON d.id = n.delivery_id
          WHERE n.group_id = $1 AND n.created_at > NOW() - INTERVAL '16 hours'
            AND COALESCE(n.receipt_key, '') NOT LIKE $2 || '%'
            AND (d.state IN ('queued', 'processing', 'retry') OR (n.delivery_id IS NULL AND n.status = 'queued'))
          LIMIT 1`,
        [groupId, ownPrefix]);
    return pending.rows.length === 0;
}

/**
 * Mensajes al chat del grupo de WhatsApp (docs/mensajes-al-grupo.md). Opt-in por grupo
 * (`modules_config.groupChat`), reloj REAL de Ecuador (nunca TimeService): son envíos.
 *
 * - Día 1 de cada mes del ciclo: saludo de inicio de mes, cuando ya salieron los mensajes
 *   privados del día (recordatorios o bienvenida).
 * - Día siguiente al vencimiento: resumen con lo recaudado (sin gestión), los préstamos del
 *   período, el dinero disponible y quién no pagó a tiempo ese mes.
 * - Préstamos y actividades nuevos (con dinero de la caja): un aviso con lo que queda.
 *
 * En prueba, todo le llega al administrador (canal de administración o `ADMIN_WHATSAPP_PHONE`) en vez de al grupo.
 * Cada mensaje tiene su clave en `notification_logs.receipt_key`: repetir la corrida no duplica.
 */
@Injectable()
export class GroupChatService {
    private readonly logger = new Logger(GroupChatService.name);
    private running = false;

    constructor(
        private readonly db: DatabaseService,
        @Optional() private readonly queue?: NotificationQueueService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    @Cron('*/10 8-19 * * *', { name: 'group-chat-messages', timeZone: 'America/Guayaquil' })
    async runScheduled(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            const sent = await this.runAll();
            if (sent) this.logger.log(`Mensajes al grupo: ${sent}`);
        } catch (error) {
            this.logger.error(`Mensajes al grupo: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
            this.running = false;
        }
    }

    async runAll(now = new Date()): Promise<number> {
        const res = await this.db.query(
            `SELECT id, name, cycle_year, modules_config, whatsapp_chat_jid, failed_months_limit
               FROM savings_groups g WHERE modules_config->'groupChat'->>'enabled' = 'true' AND ${openGroupSql('g')}`);
        let sent = 0;
        for (const group of res.rows as GroupRow[]) {
            try {
                sent += await this.runGroup(group, now);
            } catch (error) {
                this.logger.error(`Mensajes al grupo ${group.name}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return sent;
    }

    private async runGroup(group: GroupRow, now: Date): Promise<number> {
        const config = groupChatConfig(group.modules_config);
        const target = await this.target(group, config);
        if (!config.enabled || !target) return 0;
        const mode = config.test ? 'test' : 'live';
        const today = ecuadorToday(now);
        let sent = 0;

        // Préstamos y actividades nuevos: en cualquier momento del horario, juntos si hay varios.
        if (config.since) {
            const loans = await this.newLoans(group.id, config.since, mode);
            if (loans.length) {
                const text = buildGroupLoansMessage({ loans: loans.map((l) => l.item), available: await this.available(group.id) });
                if (await this.send(group, target, config, 'loans', loans.map((l) => `group-chat:${mode}:loan:${l.id}`), text)) sent++;
            }
            const activities = await this.newActivities(group.id, config.since, mode);
            if (activities.length) {
                const text = buildGroupActivityMessage({ activities: activities.map((a) => a.item), available: await this.available(group.id) });
                if (await this.send(group, target, config, 'activities', activities.map((a) => `group-chat:${mode}:activity:${a.id}`), text)) sent++;
            }
        }

        if (ecuadorMinutes(now) < SCHEDULED_FROM_MINUTES) return sent;
        const payDay = this.payDay(group);
        const start = monthStartFor(today, group.cycle_year);
        if (start) {
            const key = `group-chat:${mode}:month:${today.slice(0, 7)}`;
            if (!(await this.exists(key)) && await this.membersDone(group.id)) {
                const text = await this.monthStartText(group, start.month0, payDay);
                if (await this.send(group, target, config, 'month', [key], text)) sent++;
            }
        }
        const summary = summaryMonthFor(today, group.cycle_year, payDay);
        if (summary) {
            const key = `group-chat:${mode}:summary:${summary.year}-${String(summary.month0 + 1).padStart(2, '0')}`;
            if (!(await this.exists(key)) && await this.membersDone(group.id)) {
                const text = await this.summaryText(group, summary.month0, payDay, now);
                if (await this.send(group, target, config, 'summary', [key], text)) sent++;
            }
        }
        return sent;
    }

    // ── Estado y configuración (tarjeta «Mensajes al grupo») ──────────────────────────────

    async getStatus(groupId: string, now = new Date()) {
        const group = await this.group(groupId);
        const config = groupChatConfig(group.modules_config);
        const today = ecuadorToday(now);
        const payDay = this.payDay(group);
        const [y, m] = today.split('-').map(Number);
        // Mes del ciclo que se muestra: el actual si está dentro del ciclo; si no, enero.
        const month0 = y === group.cycle_year ? m - 1 : 0;
        const nextMonthStart = y < group.cycle_year ? `${group.cycle_year}-01-01`
            : y === group.cycle_year && m < 12 ? `${y}-${String(m + 1).padStart(2, '0')}-01` : null;
        const nextSummary = Array.from({ length: 12 }, (_, i) => summaryDate(group.cycle_year, i, payDay)).find((d) => d >= today) ?? null;
        const sentRes = await this.db.query(
            `SELECT count(*)::int AS n FROM notification_logs WHERE group_id = $1 AND receipt_key LIKE 'group-chat:live:%'`, [group.id]);
        const available = await this.available(group.id);
        const exampleLoans = (await this.loansBetween(group.id, null, null)).slice(0, 1).map((l) => l.item);
        return {
            enabled: config.enabled,
            test: config.test,
            since: config.since,
            linked: !!group.whatsapp_chat_jid,
            adminPhoneConfigured: !!(await adminTarget(this.adminChannel)),
            payDay,
            nextMonthStart,
            nextSummary,
            sentToGroup: (sentRes.rows[0] as { n: number }).n,
            previews: {
                monthStart: await this.monthStartText(group, month0, payDay, true),
                summary: await this.summaryText(group, month0, payDay, now),
                loans: buildGroupLoansMessage({ loans: exampleLoans.length ? exampleLoans : [{ name: 'Pérez López - Ana María', amount: 300 }], available }),
                activity: buildGroupActivityMessage({ activities: [{ name: 'Rifa navideña', amount: 150 }], available }),
            },
        };
    }

    async setConfig(groupId: string, input: { enabled: boolean; test: boolean }, actor?: string) {
        const group = await this.group(groupId);
        const current = groupChatConfig(group.modules_config);
        if (input.enabled && !input.test && !group.whatsapp_chat_jid) {
            throw new BadRequestException('Primero vincula el grupo de WhatsApp (tarjeta «Grupo de WhatsApp»).');
        }
        // Los préstamos y actividades se avisan desde que se enciende o se pasa de prueba a real:
        // nunca se anuncia de golpe lo de antes.
        const changed = input.enabled !== current.enabled || input.test !== current.test;
        const since = input.enabled ? (changed || !current.since ? new Date().toISOString() : current.since) : current.since;
        const value = { enabled: input.enabled, test: input.test, since };
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            await client.query(
                `UPDATE savings_groups SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{groupChat}', $2::jsonb) WHERE id = $1`,
                [group.id, JSON.stringify(value)]);
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        return { success: true, ...value };
    }

    // ── Textos ────────────────────────────────────────────────────────────────────────────

    private async monthStartText(group: GroupRow, month0: number, payDay: number, preview = false): Promise<string> {
        const firstOfCycle = month0 === 0;
        let membersNotified = preview;
        let rulesSent = false;
        if (firstOfCycle) {
            const welcome = (group.modules_config as { welcome?: { enabled?: boolean } } | null)?.welcome?.enabled === true;
            const doc = await this.db.query('SELECT 1 FROM group_welcome_documents WHERE group_id = $1', [group.id]).catch(() => ({ rows: [] }));
            rulesSent = welcome && doc.rows.length > 0;
            if (!preview) membersNotified = await this.privateMessagesToday(group.id, ['group_welcome']);
            else membersNotified = welcome;
        } else if (!preview) {
            membersNotified = await this.privateMessagesToday(group.id, null);
        }
        return buildGroupMonthStartMessage({ month0, firstOfCycle, membersNotified, rulesSent, dueDay: dueDayOf(group.cycle_year, month0, payDay), payTo: payToFromConfig(group.modules_config) });
    }

    private async summaryText(group: GroupRow, month0: number, payDay: number, now: Date): Promise<string> {
        const period = `${group.cycle_year}-${String(month0 + 1).padStart(2, '0')}`;
        // Período: desde el resumen anterior (o desde siempre, en el primer mes) hasta el día del resumen.
        const to = summaryDate(group.cycle_year, month0, payDay);
        const from = month0 === 0 ? null : summaryDate(group.cycle_year, month0 - 1, payDay);
        const fromTs = from ? ecuadorMidnightUtc(from) : null;
        const toTs = ecuadorMidnightUtc(to);
        const collectedRes = await this.db.query(
            `SELECT c.type, COALESCE(SUM(va.amount), 0) AS amount, COALESCE(SUM(va.fine_amount), 0) AS fine
               FROM voucher_allocations va
               JOIN vouchers v ON v.id = va.voucher_id
               JOIN charges c ON c.id = va.charge_id
              WHERE c.group_id = $1 AND c.type <> 'adminFee'
                AND ($2::timestamp IS NULL OR v.date >= $2::timestamp) AND v.date < $3::timestamp
              GROUP BY c.type`,
            [group.id, fromTs, toTs]);
        const { lines, total } = collectedByConcept(collectedRes.rows as CollectedRow[]);
        const loans = (await this.loansBetween(group.id, fromTs, toTs)).map((l) => l.item);
        return buildGroupCollectionSummaryMessage({
            month0, collected: lines, total, loans,
            available: await this.available(group.id),
            defaulters: await this.defaulters(group, period, now),
        });
    }

    // ── Datos ─────────────────────────────────────────────────────────────────────────────

    /** Dinero disponible: el mismo que la tarjeta «Capital disponible» (getLiquidity). */
    private async available(groupId: string): Promise<number> {
        const cash = await loadGroupCash(this.db, groupId);
        return Math.max(0, roundMoney(cash.cash));
    }

    /** Socios activos (no SOMA) que fallaron el mes `period`, con sus meses con atraso del ciclo. */
    private async defaulters(group: GroupRow, period: string, now: Date): Promise<Defaulter[]> {
        const membersRes = await this.db.query(
            `SELECT gm.user_id, u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name
               FROM group_members gm JOIN users u ON u.id = gm.user_id
              WHERE gm.group_id = $1 AND NOT u.is_soma AND COALESCE(gm.status, 'active') NOT IN ('suspended', 'settled')`,
            [group.id]);
        const chargesRes = await this.db.query(
            `SELECT user_id, type, period, amount, status, due_date, paid_at, notes, interest_waived
               FROM charges WHERE group_id = $1 AND type = ANY($2::text[]) AND period LIKE $3`,
            [group.id, [...FAILED_MONTH_TYPES], `${group.cycle_year}-%`]);
        const byUser = new Map<string, FailureCharge[]>();
        for (const row of chargesRes.rows as (FailureCharge & { user_id: string })[]) {
            byUser.set(row.user_id, [...(byUser.get(row.user_id) ?? []), row]);
        }
        const limit = failedMonthsLimit(group.failed_months_limit);
        const result: Defaulter[] = [];
        for (const member of membersRes.rows as Array<{ user_id: string; first_name: string | null; middle_name: string | null; last_name: string | null; second_last_name: string | null }>) {
            const months = failedMonths(byUser.get(member.user_id) ?? [], now);
            if (months.some((m) => m.period === period)) result.push({ name: formatFullName(member), count: months.length, limit });
        }
        return result.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    }

    private async loansBetween(groupId: string, fromTs: string | null, toTs: string | null): Promise<Array<{ id: string; item: NamedAmount }>> {
        const res = await this.db.query(
            `SELECT l.id, COALESCE(NULLIF(l.original_amount, 0), l.amount) AS amount, u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name
               FROM loans l JOIN users u ON u.id = l.user_id
              WHERE l.group_id = $1 AND ($2::timestamp IS NULL OR l.created_at >= $2::timestamp)
                AND ($3::timestamp IS NULL OR l.created_at < $3::timestamp)
              ORDER BY l.created_at DESC`,
            [groupId, fromTs, toTs]);
        return (res.rows as Array<{ id: string; amount: string; first_name: string | null; middle_name: string | null; last_name: string | null; second_last_name: string | null }>)
            .map((r) => ({ id: r.id, item: { name: formatFullName(r), amount: roundMoney(Number(r.amount)) } }));
    }

    /** Préstamos creados desde que se encendió (o se pasó a real) y todavía no avisados. */
    private async newLoans(groupId: string, since: string, mode: string) {
        const res = await this.db.query(
            `SELECT l.id, COALESCE(NULLIF(l.original_amount, 0), l.amount) AS amount, u.first_name, u.middle_name, u.second_name AS last_name, u.second_last_name
               FROM loans l JOIN users u ON u.id = l.user_id
              WHERE l.group_id = $1 AND l.created_at >= ($2::timestamptz AT TIME ZONE 'UTC')
                AND NOT EXISTS (SELECT 1 FROM notification_logs n WHERE n.receipt_key = 'group-chat:' || $3 || ':loan:' || l.id::text)
              ORDER BY l.created_at`,
            [groupId, since, mode]);
        return (res.rows as Array<{ id: string; amount: string; first_name: string | null; middle_name: string | null; last_name: string | null; second_last_name: string | null }>)
            .map((r) => ({ id: r.id, item: { name: formatFullName(r), amount: roundMoney(Number(r.amount)) } }));
    }

    /** Actividades financiadas con dinero de la caja (costo > 0), creadas desde `since` y no avisadas. */
    private async newActivities(groupId: string, since: string, mode: string) {
        const res = await this.db.query(
            `SELECT a.id, a.name, a.investment_cost
               FROM extra_activities a
              WHERE a.group_id = $1 AND COALESCE(a.investment_cost, 0) > 0
                AND a.created_at >= ($2::timestamptz AT TIME ZONE 'UTC')
                AND NOT EXISTS (SELECT 1 FROM notification_logs n WHERE n.receipt_key = 'group-chat:' || $3 || ':activity:' || a.id::text)
              ORDER BY a.created_at`,
            [groupId, since, mode]);
        return (res.rows as Array<{ id: string; name: string; investment_cost: string }>)
            .map((r) => ({ id: r.id, item: { name: r.name, amount: roundMoney(Number(r.investment_cost)) } }));
    }

    private membersDone(groupId: string): Promise<boolean> {
        return privateMessagesDone(this.db, groupId, 'group-chat:');
    }

    /** ¿Hoy salió algún mensaje privado a socios de este grupo (de esos subtipos, o recordatorios)? */
    private async privateMessagesToday(groupId: string, subtypes: string[] | null): Promise<boolean> {
        const res = await this.db.query(
            `SELECT 1 FROM notification_logs
              WHERE group_id = $1 AND status = 'sent' AND created_at > NOW() - INTERVAL '16 hours'
                AND ${subtypes ? 'subtype = ANY($2::text[])' : "category IN ('payment_reminder', 'consolidated')"}
              LIMIT 1`,
            subtypes ? [groupId, subtypes] : [groupId]);
        return res.rows.length > 0;
    }

    private payDay(group: GroupRow): number {
        const fees = (group.modules_config as { fees?: { paymentDayOfMonth?: unknown } } | null)?.fees;
        const day = Number(fees?.paymentDayOfMonth);
        return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 15;
    }

    /** En prueba, al administrador: su canal de administración o, si no hay, su privado. */
    private async target(group: GroupRow, config: GroupChatConfig): Promise<string | null> {
        if (config.test) return adminTarget(this.adminChannel);
        return group.whatsapp_chat_jid;
    }

    private async group(groupId: string): Promise<GroupRow> {
        const res = await this.db.query(
            `SELECT id, name, cycle_year, modules_config, whatsapp_chat_jid, failed_months_limit
               FROM savings_groups WHERE id::text = $1 OR slug = $1`, [groupId]);
        if (!res.rows.length) throw new NotFoundException('Grupo no encontrado');
        return res.rows[0] as GroupRow;
    }

    private async exists(key: string): Promise<boolean> {
        const res = await this.db.query('SELECT 1 FROM notification_logs WHERE receipt_key = $1', [key]);
        return res.rows.length > 0;
    }

    // Una fila por clave (préstamo, actividad o mensaje programado); un solo WhatsApp las cubre.
    private async send(group: GroupRow, target: string, config: GroupChatConfig, kind: Kind, keys: string[], text: string): Promise<boolean> {
        if (!this.queue) return false;
        const message = config.test ? testWrap(text) : text;
        const logIds: string[] = [];
        for (const key of keys) {
            const log = await this.db.query(
                `INSERT INTO notification_logs (group_id, member_name, phone, category, subtype, message, status, receipt_key)
                 VALUES ($1, $2, $3, 'custom', $4, $5, 'queued', $6)
                 ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
                 RETURNING id`,
                [group.id, config.test ? 'Administración (prueba)' : 'Grupo de WhatsApp', target, `group_chat_${kind}`, message, key]);
            if (log.rows.length) logIds.push((log.rows[0] as { id: string }).id);
        }
        if (!logIds.length) return false;
        await this.queue.enqueue(target, message, async () => { }, { logIds, priority: 'scheduled' });
        return true;
    }
}
