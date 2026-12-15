import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { auditActorId } from '../common/audit-actor';
import { NotificationQueueService } from './notification-queue.service';
import { groupByPhone, loadNoticeRecipients, type NoticeRecipient } from '../messaging/recipients';
import {
    birthdayConfig,
    buildBirthdayMessage,
    buildBirthdayRelayMessage,
    daysUntilBirthday,
    isBirthdayOn,
    nextBirthdayDate,
} from './birthday';
import { openGroupSql } from '../groups/group-closed';

interface MemberRow {
    group_id: string;
    group_name: string;
    cycle_year: number;
    user_id: string;
    first_name: string;
    middle_name: string | null;
    last_name: string;
    second_last_name: string | null;
    fecha_nacimiento: string | null;
    sexo: string | null;
}

interface Part { key: string; groupId: string; userId: string; reader: NoticeRecipient; sexo: string | null }

/** Día calendario de Ecuador (YYYY-MM-DD) del reloj REAL: es un envío de WhatsApp. */
export const ecuadorToday = (now = new Date()): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/**
 * Felicitaciones de cumpleaños por WhatsApp (docs/cumpleanos.md). En los grupos que la tienen
 * encendida, el día del cumpleaños (8:00 a 20:00 de Ecuador, reloj real, nunca TimeService)
 * cada socio recibe un saludo, una sola vez por año aunque esté en varios grupos. Si sus avisos
 * van a un responsable, el responsable recibe «Hoy cumple años Eva»; si responde por varias
 * personas que cumplen el mismo día, un solo mensaje.
 */
@Injectable()
export class BirthdayService {
    private readonly logger = new Logger(BirthdayService.name);

    constructor(
        private readonly db: DatabaseService,
        @Optional() private readonly queue?: NotificationQueueService,
    ) { }

    @Cron('*/15 8-19 * * *', { name: 'birthdays', timeZone: 'America/Guayaquil' })
    async runScheduled(): Promise<void> {
        try {
            const { sent } = await this.sendToday();
            if (sent) this.logger.log(`Cumpleaños: ${sent} mensajes`);
        } catch (error) {
            this.logger.error(`Cumpleaños: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    /** Socios (no SOMA, no liquidados) de los grupos con cumpleaños encendido, o de uno solo. */
    private async members(groupId?: string): Promise<MemberRow[]> {
        const res = await this.db.query(
            `SELECT g.id AS group_id, g.name AS group_name, g.cycle_year, u.id AS user_id, u.first_name, u.middle_name,
                    u.second_name AS last_name, u.second_last_name, u.fecha_nacimiento, to_jsonb(u)->>'sexo' AS sexo
               FROM savings_groups g
               JOIN group_members gm ON gm.group_id = g.id
               JOIN users u ON u.id = gm.user_id
              WHERE NOT u.is_soma AND gm.status IS DISTINCT FROM 'settled'
                AND ${groupId ? '(g.id::text = $1 OR g.slug = $1)' : `g.modules_config->'birthdays'->>'enabled' = 'true' AND ${openGroupSql('g')}`}
              ORDER BY g.cycle_year DESC, g.created_at DESC, u.first_name, u.id`,
            groupId ? [groupId] : [],
        );
        return res.rows as MemberRow[];
    }

    /** Envía las felicitaciones de hoy que falten. Repetir la corrida nunca duplica. */
    async sendToday(now = new Date()): Promise<{ sent: number }> {
        const today = ecuadorToday(now);
        const year = today.slice(0, 4);
        // Una vez por persona y año: si está en dos grupos, cuenta el del ciclo más reciente.
        const chosen = new Map<string, MemberRow>();
        for (const row of await this.members()) {
            if (!chosen.has(row.user_id) && isBirthdayOn(row.fecha_nacimiento, today)) chosen.set(row.user_id, row);
        }
        if (!chosen.size) return { sent: 0 };
        const byGroup = new Map<string, MemberRow[]>();
        for (const row of chosen.values()) byGroup.set(row.group_id, [...(byGroup.get(row.group_id) || []), row]);
        const parts: Part[] = [];
        for (const [groupId, rows] of byGroup) {
            const contacts = await loadNoticeRecipients(this.db, groupId, rows.map((r) => r.user_id));
            for (const row of rows) {
                for (const reader of contacts.get(row.user_id) ?? []) {
                    parts.push({
                        key: `birthday:${year}:${row.user_id}${reader.route === 'head' ? ':head' : ''}`,
                        groupId, userId: row.user_id, reader, sexo: row.sexo,
                    });
                }
            }
        }
        const pending = await this.pendingKeys(parts.map((p) => p.key));
        const todo = parts.filter((p) => pending.has(p.key));
        let sent = 0;
        // Al cumpleañero, su propio saludo.
        for (const part of todo.filter((p) => p.reader.route === 'own')) {
            const text = buildBirthdayMessage({ firstName: part.reader.memberFirstName, seed: `${year}:${part.userId}` });
            if (await this.send(part.reader.phone, text, [part])) sent++;
        }
        // A cada responsable, un mensaje con todas las personas por las que responde.
        for (const batch of groupByPhone(todo.filter((p) => p.reader.route === 'head'))) {
            const text = buildBirthdayRelayMessage({
                recipientName: batch.recipientFirstName,
                people: batch.items.map((p) => ({ firstName: p.reader.memberFirstName, sexo: p.sexo })),
            });
            if (await this.send(batch.phone, text, batch.items)) sent++;
        }
        return { sent };
    }

    /** Estado para la tarjeta de Configuración: hoy, los próximos 30 días y una muestra. */
    async getStatus(groupId: string, now = new Date()) {
        const groupRes = await this.db.query('SELECT id, modules_config FROM savings_groups WHERE id::text = $1 OR slug = $1', [groupId]);
        const group = groupRes.rows[0] as { id: string; modules_config: unknown } | undefined;
        if (!group) throw new NotFoundException('Grupo no encontrado');
        const today = ecuadorToday(now);
        const rows = await this.members(group.id);
        const upcoming = rows
            .map((r) => ({
                userId: r.user_id, firstName: r.first_name, middleName: r.middle_name, lastName: r.last_name, secondLastName: r.second_last_name,
                inDays: daysUntilBirthday(r.fecha_nacimiento, today), fecha: r.fecha_nacimiento,
            }))
            .filter((r): r is typeof r & { inDays: number } => r.inDays !== null && r.inDays <= 30)
            .sort((a, b) => a.inDays - b.inDays || a.firstName.localeCompare(b.firstName))
            .map(({ fecha, ...r }) => ({ ...r, date: nextBirthdayDate(fecha, today) }));
        const sentRes = await this.db.query(
            // Saludados este año, aunque el saludo haya salido por otro de sus grupos.
            `SELECT count(DISTINCT nl.user_id)::int AS n FROM notification_logs nl
              WHERE nl.receipt_key LIKE $1 AND nl.user_id IN (SELECT user_id FROM group_members WHERE group_id = $2)`,
            [`birthday:${today.slice(0, 4)}:%`, group.id]);
        const sample = rows[0];
        return {
            enabled: birthdayConfig(group.modules_config as { birthdays?: unknown }).enabled,
            today,
            upcoming,
            withoutBirthDate: rows.filter((r) => daysUntilBirthday(r.fecha_nacimiento, today) === null).length,
            sentThisYear: (sentRes.rows[0] as { n: number }).n,
            preview: buildBirthdayMessage({ firstName: sample?.first_name || 'Ana', seed: `${today.slice(0, 4)}:${sample?.user_id || 'ejemplo'}` }),
        };
    }

    async setEnabled(groupId: string, enabled: boolean, actor?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            const res = await client.query(
                `UPDATE savings_groups
                    SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{birthdays}', $2::jsonb)
                  WHERE id::text = $1 OR slug = $1 RETURNING id`,
                [groupId, JSON.stringify({ enabled })]);
            if (!res.rows.length) throw new NotFoundException('Grupo no encontrado');
            await client.query('COMMIT');
            return { success: true, enabled };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    private async pendingKeys(keys: string[]): Promise<Set<string>> {
        if (!keys.length) return new Set();
        const res = await this.db.query('SELECT receipt_key FROM notification_logs WHERE receipt_key = ANY($1::text[])', [keys]);
        const done = new Set((res.rows as { receipt_key: string }[]).map((r) => r.receipt_key));
        return new Set(keys.filter((k) => !done.has(k)));
    }

    // notification_logs primero, una fila por persona con su clave única; un WhatsApp las cubre.
    private async send(phone: string, text: string, parts: Part[]): Promise<boolean> {
        if (!this.queue) return false;
        const logIds: string[] = [];
        for (const part of parts) {
            const log = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
                 VALUES ($1, $2, $3, $4, 'custom', 'birthday', $5, 'queued', $6)
                 ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
                 RETURNING id`,
                [part.groupId, part.userId, part.reader.memberFirstName, phone, text, part.key]);
            if (log.rows.length) logIds.push((log.rows[0] as { id: string }).id);
        }
        if (!logIds.length) return false;
        await this.queue.enqueue(phone, text, async () => { }, { logIds, priority: 'scheduled' });
        return true;
    }
}
