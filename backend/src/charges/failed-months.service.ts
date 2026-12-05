import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { auditActorId } from '../common/audit-actor';
import {
  FAILED_MONTH_TYPES,
  MAX_FAILED_MONTHS_LIMIT,
  failedMonths,
  failedMonthsLimit,
  recentlyFailed,
  summarizeFailures,
  type FailureCharge,
  type MemberFailures,
} from './failed-months';
import { buildFailedMonthMessage, buildFailedMonthsAdminMessage } from './failed-months-message';

interface GroupRow { id: string; name: string; cycle_year: number; failed_months_limit: number }
interface MemberRow {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  second_last_name: string | null;
  telefono: string | null;
  status: string | null;
  family_head_id: string | null;
  notification_mode: string | null;
}

export interface MemberFailureView extends MemberFailures {
  userId: string;
  firstName: string;
  lastName: string;
  status: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Meses fallados (docs/meses-fallados.md): se recalculan siempre desde los cargos (ver
 * failed-months.ts). Este servicio los lee por grupo o por socio, guarda el límite del grupo y
 * corre el aviso diario. Nunca suspende: al llegar al límite avisa a la administración.
 * Reloj REAL de Ecuador (nunca TimeService): decide envíos de WhatsApp.
 */
@Injectable()
export class FailedMonthsService {
  private readonly logger = new Logger(FailedMonthsService.name);

  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly queue?: NotificationQueueService,
  ) {}

  private async group(slugOrId: string): Promise<GroupRow> {
    const res = await this.db.query(
      `SELECT id, name, cycle_year, failed_months_limit FROM savings_groups WHERE ${UUID.test(slugOrId) ? 'id = $1::uuid' : 'slug = $1'}`,
      [slugOrId],
    );
    if (!res.rows.length) throw new NotFoundException('Grupo no encontrado');
    return res.rows[0] as GroupRow;
  }

  private async members(groupId: string, userId?: string): Promise<MemberRow[]> {
    const res = await this.db.query(
      `SELECT gm.user_id, u.first_name, u.second_name AS last_name, u.second_last_name, soma_contact_phone(gm.group_id, gm.user_id) AS telefono,
              gm.status, gm.family_head_id, gm.notification_mode
       FROM group_members gm JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1 ${userId ? 'AND gm.user_id = $2' : ''}`,
      userId ? [groupId, userId] : [groupId],
    );
    return res.rows as MemberRow[];
  }

  private async chargesByUser(group: GroupRow, userId?: string): Promise<Map<string, FailureCharge[]>> {
    const res = await this.db.query(
      `SELECT user_id, type, period, amount, status, due_date, paid_at, notes, interest_waived
       FROM charges
       WHERE group_id = $1 AND type = ANY($2::text[]) AND period LIKE $3 ${userId ? 'AND user_id = $4' : ''}`,
      userId
        ? [group.id, [...FAILED_MONTH_TYPES], `${group.cycle_year}-%`, userId]
        : [group.id, [...FAILED_MONTH_TYPES], `${group.cycle_year}-%`],
    );
    const map = new Map<string, FailureCharge[]>();
    for (const row of res.rows as (FailureCharge & { user_id: string })[]) {
      const list = map.get(row.user_id) || [];
      list.push(row);
      map.set(row.user_id, list);
    }
    return map;
  }

  private view(member: MemberRow, charges: FailureCharge[], limit: number, now: Date): MemberFailureView {
    const status = member.status || 'active';
    return {
      userId: member.user_id,
      firstName: member.first_name || '',
      lastName: [member.last_name, member.second_last_name].filter(Boolean).join(' '),
      status,
      ...summarizeFailures(failedMonths(charges, now), limit, status),
    };
  }

  /** Todos los socios del grupo con sus meses fallados (panel de Suspensión). */
  async getGroupFailures(slugOrId: string, now = new Date()) {
    const group = await this.group(slugOrId);
    const limit = failedMonthsLimit(group.failed_months_limit);
    const [members, charges] = await Promise.all([this.members(group.id), this.chargesByUser(group)]);
    return {
      groupId: group.id,
      year: group.cycle_year,
      limit,
      members: members
        .map((member) => this.view(member, charges.get(member.user_id) || [], limit, now))
        .sort((a, b) => b.count - a.count || a.lastName.localeCompare(b.lastName)),
    };
  }

  /** Los meses fallados del propio socio. El socio sale del JWT, nunca de la URL. */
  async getMine(userId: string, slugOrId: string, now = new Date()) {
    const group = await this.group(slugOrId);
    const [member] = await this.members(group.id, userId);
    if (!member) throw new ForbiddenException('No perteneces a este grupo');
    const limit = failedMonthsLimit(group.failed_months_limit);
    const charges = await this.chargesByUser(group, userId);
    const view = this.view(member, charges.get(userId) || [], limit, now);
    return {
      groupId: group.id, year: group.cycle_year, status: view.status, count: view.count, limit: view.limit,
      months: view.months, toSuspend: view.toSuspend, lastWarning: view.lastWarning,
    };
  }

  async setLimit(slugOrId: string, value: unknown, actorId?: string) {
    const limit = Number(value);
    if (!Number.isInteger(limit) || limit < 0 || limit > MAX_FAILED_MONTHS_LIMIT) {
      throw new BadRequestException(`El límite debe ser un número entero entre 0 y ${MAX_FAILED_MONTHS_LIMIT} (0 = sin control)`);
    }
    const group = await this.group(slugOrId);
    const client = await this.db.getClient();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actorId)]);
      await client.query('UPDATE savings_groups SET failed_months_limit = $1 WHERE id = $2', [limit, group.id]);
      await client.query('COMMIT');
      return { success: true, limit };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // ── Aviso diario ──────────────────────────────────────────────────────────

  @Cron('45 8 * * *', { name: 'failed-months-daily', timeZone: 'America/Guayaquil' })
  async runDaily(): Promise<void> {
    try {
      const groups = await this.db.query('SELECT id FROM savings_groups WHERE failed_months_limit > 0');
      for (const row of groups.rows as { id: string }[]) await this.notifyGroup(row.id);
    } catch (error) {
      this.logger.error(`Meses fallados: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Avisa los fallos recientes de cada socio activo y, al llegar al límite, a la administración. */
  async notifyGroup(groupId: string, now = new Date()): Promise<{ memberMessages: number; adminMessages: number }> {
    const group = await this.group(groupId);
    const limit = failedMonthsLimit(group.failed_months_limit);
    if (!limit) return { memberMessages: 0, adminMessages: 0 };
    const [members, charges] = await Promise.all([this.members(group.id), this.chargesByUser(group)]);
    const byId = new Map(members.map((m) => [m.user_id, m]));
    let memberMessages = 0;
    let adminMessages = 0;
    for (const member of members) {
      const view = this.view(member, charges.get(member.user_id) || [], limit, now);
      if (view.status === 'suspended' || view.status === 'settled' || !view.count) continue;
      for (const month of recentlyFailed(view.months, now)) {
        const position = view.months.findIndex((m) => m.period === month.period) + 1;
        const text = buildFailedMonthMessage({
          firstName: view.firstName, groupName: group.name, period: month.period, items: month.items, count: position, limit,
        });
        for (const [suffix, phone] of this.recipients(member, byId)) {
          const sent = await this.send({
            key: `failed-month:${group.id}:${member.user_id}:${month.period}${suffix}`,
            phone, text, subtype: 'failed_month', groupId: group.id, userId: member.user_id, memberName: view.firstName,
          });
          if (sent) memberMessages++;
        }
      }
      const adminPhone = process.env.ADMIN_WHATSAPP_PHONE;
      if (view.toSuspend && adminPhone) {
        const sent = await this.send({
          key: `failed-months-limit:${group.id}:${member.user_id}:${group.cycle_year}`,
          phone: adminPhone,
          text: buildFailedMonthsAdminMessage({
            memberName: `${view.lastName} - ${view.firstName}`, groupName: group.name, periods: view.months.map((m) => m.period), limit,
          }),
          subtype: 'failed_months_admin', groupId: group.id, userId: null, memberName: null,
        });
        if (sent) adminMessages++;
      }
    }
    if (memberMessages || adminMessages) {
      this.logger.log(`Meses fallados ${group.name}: ${memberMessages} avisos a socios, ${adminMessages} a la administración`);
    }
    return { memberMessages, adminMessages };
  }

  /** A quién va el aviso del socio: igual que los recordatorios (own / head_only / both). */
  private recipients(member: MemberRow, byId: Map<string, MemberRow>): [string, string][] {
    const own = (member.telefono || '').trim();
    const head = member.family_head_id ? (byId.get(member.family_head_id)?.telefono || '').trim() : '';
    const mode = member.notification_mode || 'own';
    const list: [string, string][] = [];
    if ((mode !== 'head_only' || !head) && own) list.push(['', own]);
    if ((mode === 'head_only' || mode === 'both') && head && head !== own) list.push([':head', head]);
    return list;
  }

  // notification_logs primero, con clave única (receipt_key): repetir el aviso diario nunca
  // duplica un mensaje. Luego la cola durable, que actualiza el log.
  private async send(input: {
    key: string; phone: string; text: string; subtype: string; groupId: string | null; userId: string | null; memberName: string | null;
  }): Promise<boolean> {
    if (!this.queue) return false;
    const log = await this.db.query(
      `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
       VALUES ($1, $2, $3, $4, 'custom', $5, $6, 'queued', $7)
       ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
       RETURNING id`,
      [input.groupId, input.userId, input.memberName, input.phone, input.subtype, input.text, input.key],
    );
    if (!log.rows.length) return false;
    await this.queue.enqueue(input.phone, input.text, async () => { }, { logIds: [(log.rows[0] as { id: string }).id] });
    return true;
  }
}
