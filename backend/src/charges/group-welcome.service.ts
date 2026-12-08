import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { createHash } from 'crypto';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { auditActorId } from '../common/audit-actor';
import { skipsDecemberFee, type GroupConfig } from '../groups/group-config';
import { extraSavingsConfig } from '../capital/extra-savings.service';
import { usesCapitalBooks } from '../capital/capital-funding';
import {
    buildGroupWelcomeDocumentCaption,
    buildGroupWelcomeFamilyMessage,
    buildGroupWelcomeMessage,
    parseWelcomeDocument,
    summarizeWelcomeCharges,
    welcomeConfig,
    welcomeDocumentKey,
    welcomeWindowOpen,
    type WelcomeCharge,
    type DueDayChange,
    type WelcomeSummary,
} from './group-welcome';
import { greetingFields, groupByPhone, loadNoticeRecipients, type NoticeRecipient } from '../messaging/recipients';
import { payToFromConfig, type PayTo } from '../messaging/message-catalog';

interface GroupRow { id: string; name: string; cycle_year: number; modules_config: GroupConfig | null; capital_books: boolean }
interface WelcomeCommon { groupName: string; skipsDecember: boolean; extraSavingsMin: number | null; hasDocument: boolean; payTo: PayTo | null }
interface WelcomePart { key: string; userId: string; memberName: string; reader: NoticeRecipient; summary: WelcomeSummary; dueDayChange: DueDayChange | null }

/** Día máximo de pago de la cuota según la configuración del grupo (null si no cobra cuota). */
const dueDayOf = (config: GroupConfig): number | null => {
    const fees = (config as { fees?: { enabled?: unknown; paymentDayOfMonth?: unknown } }).fees;
    const day = Math.trunc(Number(fees?.paymentDayOfMonth));
    return fees?.enabled === true && day >= 1 && day <= 31 ? day : null;
};
/** Un WhatsApp: a un teléfono, por una o varias personas (sus partes). */
interface Outgoing { phone: string; text: string; parts: WelcomePart[] }
interface WelcomeDocument { file_name: string; content: Buffer; file_size: number; uploaded_at: Date }

/**
 * Bienvenida al ciclo por WhatsApp (docs/arranque-ciclo-2027.md). Con la bienvenida encendida
 * en el grupo, desde el 1 de enero de su ciclo (8:30 a 20:00 de Ecuador, reloj real, nunca
 * TimeService) cada socio activo que ya tiene cargos recibe una sola vez lo que tiene por
 * pagar. Un socio que entra después la recibe apenas se le asignan sus cuotas.
 */
@Injectable()
export class GroupWelcomeService {
    private readonly logger = new Logger(GroupWelcomeService.name);

    constructor(
        private readonly db: DatabaseService,
        @Optional() private readonly queue?: NotificationQueueService,
    ) { }

    @Cron('*/10 8-19 * * *', { name: 'group-welcome', timeZone: 'America/Guayaquil' })
    async runScheduled(): Promise<void> {
        try {
            const groups = await this.db.query(
                `SELECT id FROM savings_groups WHERE modules_config->'welcome'->>'enabled' = 'true'`);
            for (const row of groups.rows as { id: string }[]) await this.sendForGroup(row.id);
        } catch (error) {
            this.logger.error(`Bienvenida: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    /** Envía la bienvenida a quien todavía no la recibió (o solo a `onlyUserId`). */
    async sendForGroup(groupId: string, now = new Date(), onlyUserId?: string): Promise<{ sent: number }> {
        const group = await this.group(groupId);
        if (!welcomeConfig(group.modules_config).enabled || !welcomeWindowOpen(group.cycle_year, now)) return { sent: 0 };
        const document = await this.document(group.id, true);
        let sent = 0;
        const { parts, common } = await this.compose(group, onlyUserId);
        const pending = await this.pendingKeys(group.id, parts.map((p) => p.key));
        // La del calendario respeta el horario de envío; la de un socio nuevo que la
        // administración acaba de asignar (onlyUserId) sale al momento.
        const priority = onlyUserId ? 'normal' : 'scheduled';
        for (const message of this.messages(parts.filter((p) => pending.has(p.key)), common)) {
            if (await this.send(group.id, message, priority)) sent++;
            // El PDF va justo después, como otro mensaje de la misma cola (20–90 s de espacio).
            if (document) await this.sendDocument(group, message, document, priority);
        }
        if (sent) this.logger.log(`Bienvenida ${group.name}: ${sent} mensajes`);
        return { sent };
    }

    /** Estado para la tarjeta de Configuración, con el mensaje de un socio real como muestra. */
    async getStatus(groupId: string) {
        const group = await this.group(groupId);
        const { parts, common } = await this.compose(group);
        const messages = this.messages(parts, common);
        const sentRes = await this.db.query(
            `SELECT count(DISTINCT user_id)::int AS n FROM notification_logs WHERE receipt_key LIKE $1`, [`welcome:${group.id}:%`]);
        const withoutCharges = await this.db.query(
            `SELECT count(*)::int AS n FROM group_members gm
              WHERE gm.group_id = $1 AND gm.status NOT IN ('suspended', 'settled')
                AND NOT EXISTS (SELECT 1 FROM charges c WHERE c.group_id = gm.group_id AND c.user_id = gm.user_id)`, [group.id]);
        const pending = await this.pendingKeys(group.id, parts.map((p) => p.key));
        return {
            enabled: welcomeConfig(group.modules_config).enabled,
            cycleYear: group.cycle_year,
            sent: (sentRes.rows[0] as { n: number }).n,
            waiting: new Set(parts.filter((p) => pending.has(p.key)).map((p) => p.userId)).size,
            withoutCharges: (withoutCharges.rows[0] as { n: number }).n,
            preview: messages[0]?.text ?? null,
            document: await this.document(group.id, false).then((d) => d
                ? { fileName: d.file_name, size: Number(d.file_size), uploadedAt: d.uploaded_at }
                : null),
            documentCaption: buildGroupWelcomeDocumentCaption({ groupName: group.name }),
        };
    }

    async setEnabled(groupId: string, enabled: boolean, actor?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            const res = await client.query(
                `UPDATE savings_groups
                    SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{welcome}', $2::jsonb)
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

    /** Sube (o reemplaza) el PDF del ciclo que acompaña la bienvenida. */
    async setDocument(groupId: string, body: { fileName: string; contentBase64: string }, actor?: string) {
        const group = await this.group(groupId);
        let parsed: { fileName: string; content: Buffer };
        try {
            parsed = parseWelcomeDocument(body);
        } catch (error) {
            throw new BadRequestException(error instanceof Error ? error.message : 'Archivo inválido');
        }
        await this.db.query(
            `INSERT INTO group_welcome_documents (group_id, file_name, mime_type, file_size, sha256, content, uploaded_by)
             VALUES ($1, $2, 'application/pdf', $3, $4, $5, $6)
             ON CONFLICT (group_id) DO UPDATE SET file_name = EXCLUDED.file_name, file_size = EXCLUDED.file_size,
               sha256 = EXCLUDED.sha256, content = EXCLUDED.content, uploaded_by = EXCLUDED.uploaded_by, uploaded_at = NOW()`,
            [group.id, parsed.fileName, parsed.content.length, createHash('sha256').update(parsed.content).digest('hex'),
                parsed.content, actor ?? null]);
        return { success: true, fileName: parsed.fileName, size: parsed.content.length };
    }

    async removeDocument(groupId: string) {
        const group = await this.group(groupId);
        await this.db.query('DELETE FROM group_welcome_documents WHERE group_id = $1', [group.id]);
        return { success: true };
    }

    async getDocument(groupId: string): Promise<{ fileName: string; content: Buffer }> {
        const group = await this.group(groupId);
        const document = await this.document(group.id, true);
        if (!document) throw new NotFoundException('El grupo no tiene PDF de bienvenida');
        return { fileName: document.file_name, content: document.content };
    }

    private async document(groupId: string, withContent: boolean): Promise<WelcomeDocument | null> {
        const res = await this.db.query(
            `SELECT file_name, file_size, uploaded_at${withContent ? ', content' : ''} FROM group_welcome_documents WHERE group_id = $1`,
            [groupId]);
        return (res.rows[0] as WelcomeDocument | undefined) ?? null;
    }

    private async group(groupId: string): Promise<GroupRow> {
        const res = await this.db.query(
            'SELECT id, name, cycle_year, modules_config, capital_books FROM savings_groups WHERE id::text = $1 OR slug = $1', [groupId]);
        const group = res.rows[0] as GroupRow | undefined;
        if (!group) throw new NotFoundException('Grupo no encontrado');
        return group;
    }

    /**
     * Una parte por socio y teléfono que recibe sus avisos (messaging/recipients.ts: él, su jefe
     * de familia o los dos; SOMA, su responsable). Cada parte tiene su clave: nunca se repite.
     */
    private async compose(group: GroupRow, onlyUserId?: string): Promise<{ parts: WelcomePart[]; common: WelcomeCommon }> {
        const params: unknown[] = [group.id];
        if (onlyUserId) params.push(onlyUserId);
        const membersRes = await this.db.query(
            `SELECT gm.user_id
               FROM group_members gm
               JOIN users u ON u.id = gm.user_id
              WHERE gm.group_id = $1 AND gm.status NOT IN ('suspended', 'settled')
                ${onlyUserId ? 'AND gm.user_id = $2' : ''}
              ORDER BY u.first_name`, params);
        const chargesRes = await this.db.query(
            `SELECT user_id, type, period, amount, paid_amount, fine_amount, due_date, status
               FROM charges WHERE group_id = $1 ${onlyUserId ? 'AND user_id = $2' : ''}`, params);
        const byUser = new Map<string, WelcomeCharge[]>();
        for (const row of chargesRes.rows as Array<WelcomeCharge & { user_id: string }>) {
            byUser.set(row.user_id, [...(byUser.get(row.user_id) || []), row]);
        }
        const config = group.modules_config || {};
        const extra = extraSavingsConfig(config);
        const common: WelcomeCommon = {
            groupName: group.name,
            skipsDecember: skipsDecemberFee(config),
            extraSavingsMin: usesCapitalBooks(group.capital_books) && extra.enabled && !extra.depositsPaused ? extra.minDeposit : null,
            // Con PDF, el mensaje no repite los valores del año (ya van en la ficha).
            hasDocument: !!(await this.document(group.id, false)),
            payTo: payToFromConfig(group.modules_config),
        };
        const contacts = await loadNoticeRecipients(this.db, group.id, onlyUserId ? [onlyUserId] : undefined);
        const previousDay = await this.previousDueDays(group, membersRes.rows.map((r) => (r as { user_id: string }).user_id));
        const currentDay = dueDayOf(config);
        const parts: WelcomePart[] = [];
        for (const { user_id: userId } of membersRes.rows as Array<{ user_id: string }>) {
            const charges = byUser.get(userId);
            if (!charges?.length) continue; // sin cuotas asignadas todavía: espera
            const summary = summarizeWelcomeCharges(charges);
            const base = `welcome:${group.id}:${userId}`;
            for (const reader of contacts.get(userId) ?? []) {
                parts.push({
                    // SOMA conserva su clave de siempre (solo tiene la ruta de su responsable).
                    key: reader.route === 'head' && !reader.isSoma ? `${base}:head` : base,
                    userId, reader, summary,
                    memberName: reader.isSoma ? 'SOMA' : reader.memberFirstName,
                    // Quien estuvo en el ciclo anterior con otro día de pago (15 en 2026) recibe el aviso.
                    dueDayChange: currentDay && previousDay.get(userId) && previousDay.get(userId) !== currentDay
                        ? { from: previousDay.get(userId)!, to: currentDay } : null,
                });
            }
        }
        return { parts, common };
    }

    /**
     * Agrupa las partes por teléfono: quien responde por varias personas (jefe con sus
     * dependientes, responsable de SOMA) recibe UNA bienvenida con lo de todas.
     */
    private messages(parts: WelcomePart[], common: WelcomeCommon): Outgoing[] {
        return groupByPhone(parts).map((batch) => {
            const [only] = batch.items;
            const text = batch.items.length === 1
                ? buildGroupWelcomeMessage({ ...common, ...greetingFields(only.reader), summary: only.summary, dueDayChange: only.dueDayChange })
                : buildGroupWelcomeFamilyMessage({
                    ...common,
                    dueDayChange: batch.items.find((p) => p.dueDayChange)?.dueDayChange ?? null,
                    recipientName: batch.recipientFirstName,
                    people: batch.items.map((p) => ({
                        firstName: p.reader.memberFirstName, own: p.reader.route === 'own' && !p.reader.isSoma, isSoma: p.reader.isSoma, summary: p.summary,
                    })),
                });
            return { phone: batch.phone, text, parts: batch.items };
        });
    }

    /** Día de pago de la cuota en el ciclo anterior (cycle_year - 1) de cada socio. */
    private async previousDueDays(group: GroupRow, userIds: string[]): Promise<Map<string, number>> {
        if (!userIds.length) return new Map();
        const res = await this.db.query(
            `SELECT gm.user_id, g.modules_config AS config
               FROM group_members gm JOIN savings_groups g ON g.id = gm.group_id
              WHERE g.cycle_year = $1 AND gm.user_id = ANY($2::uuid[])`,
            [group.cycle_year - 1, userIds]);
        const out = new Map<string, number>();
        for (const row of res.rows as Array<{ user_id: string; config: GroupConfig | null }>) {
            const day = dueDayOf(row.config || {});
            if (day) out.set(row.user_id, day);
        }
        return out;
    }

    private async pendingKeys(groupId: string, keys: string[]): Promise<Set<string>> {
        if (!keys.length) return new Set();
        const res = await this.db.query('SELECT receipt_key FROM notification_logs WHERE receipt_key = ANY($1::text[])', [keys]);
        const done = new Set((res.rows as { receipt_key: string }[]).map((r) => r.receipt_key));
        return new Set(keys.filter((k) => !done.has(k)));
    }

    // notification_logs primero, una fila por persona con su clave única: repetir la corrida
    // nunca duplica una bienvenida. Un solo WhatsApp las cubre a todas (la cola las marca juntas).
    private async send(groupId: string, message: Outgoing, priority: 'normal' | 'scheduled'): Promise<boolean> {
        if (!this.queue) return false;
        const logIds: string[] = [];
        for (const part of message.parts) {
            const log = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
                 VALUES ($1, $2, $3, $4, 'custom', 'group_welcome', $5, 'queued', $6)
                 ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
                 RETURNING id`,
                [groupId, part.userId, part.memberName, message.phone, message.text, part.key]);
            if (log.rows.length) logIds.push((log.rows[0] as { id: string }).id);
        }
        if (!logIds.length) return false;
        await this.queue.enqueue(message.phone, message.text, async () => { }, { logIds, priority });
        return true;
    }

    // Clave propia por TELÉFONO (welcomeDocumentKey): un jefe de familia que recibe varias
    // bienvenidas (la suya y las de sus dependientes) recibe el PDF una sola vez; y si el PDF
    // se sube después, lo recibe también quien ya tuvo la bienvenida, una sola vez.
    private async sendDocument(group: GroupRow, message: Outgoing, document: WelcomeDocument, priority: 'normal' | 'scheduled'): Promise<boolean> {
        if (!this.queue) return false;
        const caption = buildGroupWelcomeDocumentCaption({ groupName: group.name });
        const log = await this.db.query(
            `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
             VALUES ($1, $2, $3, $4, 'custom', 'group_welcome_document', $5, 'queued', $6)
             ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
             RETURNING id`,
            [group.id, message.parts[0].userId, message.parts[0].memberName, message.phone, caption, welcomeDocumentKey(group.id, message.phone)]);
        if (!log.rows.length) return false;
        await this.queue.enqueueMedia(message.phone, caption,
            { content: document.content, mimeType: 'application/pdf', fileName: document.file_name },
            async () => { }, { logIds: [(log.rows[0] as { id: string }).id], priority });
        return true;
    }
}
