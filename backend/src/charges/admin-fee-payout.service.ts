import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { auditActorId } from '../common/audit-actor';
import { fromCents, toCents } from '../common/money';
import { fullNameSql } from '../common/member-name';
import { usesCapitalBooks } from '../capital/capital-funding';
import { CapitalBooksService } from '../capital/capital-books.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { AdminChannelService, adminTarget } from '../notifications/admin-channel.service';
import { ecuadorToday } from '../notifications/birthday.service';
import { ecuadorMidnightUtc } from '../notifications/group-chat';
import { greetingFields, groupByPhone, loadNoticeRecipients, type NoticeRecipient } from '../messaging/recipients';
import {
    adminFeePayoutConfig,
    payoutTotals,
    periodLabel,
    planAdminFeeCover,
    type AdminFeePayoutConfig,
    type SavingsAvailable,
    type SettledItem,
} from './admin-fee-payout';
import {
    buildAdminFeeCoverFamilyMessage,
    buildAdminFeeCoverMessage,
    buildAdminFeePayoutAdminMessage,
    type AdminFeeCoverEntry,
} from './admin-fee-payout-message';

interface GroupRow {
    id: string;
    name: string;
    cycle_year: number;
    capital_books: boolean | null;
    modules_config: Record<string, unknown> | null;
}

interface CreatedPayout {
    id: string;
    period: string;
    items: Array<SettledItem & { id: string; dueDate: Date }>;
}

const PERSONAL_CATEGORY = 'Gestión de grupos';
const rowsOf = <T>(res: { rows: unknown[] }): T[] => res.rows as T[];
const num = (value: unknown): number => Number(value ?? 0);

/**
 * Pago mensual de la gestión al administrador (docs/pago-de-gestion.md). Opt-in por grupo
 * (`modules_config.adminFeePayout`). Reloj REAL de Ecuador (nunca TimeService): escribe dinero
 * y manda WhatsApp.
 *
 * El día después del vencimiento de la gestión, liquida los cargos `adminFee` vencidos desde el
 * mes `since`: lo pagado va tal cual y lo que falta se cubre con un anticipo del ahorro del socio
 * (cuota, luego agasajo) o del grupo. El total sale del grupo y entra como ingreso en la cuenta
 * personal elegida. La gestión no pagada sigue pendiente; cuando el socio la paga, el anticipo
 * se cierra solo (vista `admin_fee_advances`) y su ahorro vuelve.
 */
@Injectable()
export class AdminFeePayoutService {
    private readonly logger = new Logger(AdminFeePayoutService.name);
    private running = false;

    constructor(
        private readonly db: DatabaseService,
        @Optional() private readonly capital?: CapitalBooksService,
        @Optional() private readonly queue?: NotificationQueueService,
        @Optional() private readonly adminChannel?: AdminChannelService,
    ) { }

    @Cron('*/10 8-19 * * *', { name: 'admin-fee-payouts', timeZone: 'America/Guayaquil' })
    async runScheduled(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            const res = await this.db.query(
                `SELECT id FROM savings_groups WHERE modules_config->'adminFeePayout'->>'enabled' = 'true'`);
            for (const { id } of rowsOf<{ id: string }>(res)) {
                try {
                    const done = await this.runGroup(id);
                    if (done.length) this.logger.log(`Gestión liquidada en ${id}: ${done.map((p) => p.period).join(', ')}`);
                } catch (error) {
                    this.logger.error(`Pago de gestión ${id}: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        } finally {
            this.running = false;
        }
    }

    /** Liquida lo vencido de un grupo. Repetirlo no duplica nada (un cargo se liquida una vez). */
    async runGroup(groupId: string, now = new Date(), actor = 'system'): Promise<Array<{ id: string; period: string; total: number }>> {
        const group = await this.group(groupId);
        const config = adminFeePayoutConfig(group.modules_config);
        if (!config.enabled) return [];
        const recipient = await this.recipient(config.recipientUserId!);
        if (!recipient) {
            this.logger.warn(`Pago de gestión ${group.name}: la cuenta personal elegida no existe o está inactiva`);
            return [];
        }
        const today = ecuadorToday(now);
        const created: CreatedPayout[] = [];
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            // El mismo lock que todo lo que cambia el dinero libre de las bolsas.
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`capital:${group.id}`]);
            const due = await client.query(
                `SELECT c.id, c.user_id, c.period, c.amount, c.paid_amount, c.fine_amount, c.due_date
                   FROM charges c
                  WHERE c.group_id = $1 AND c.type = 'adminFee' AND c.amount > 0
                    AND c.period >= $2 AND c.due_date < $3::timestamp
                    AND NOT EXISTS (SELECT 1 FROM admin_fee_payout_items i WHERE i.charge_id = c.id AND i.reversed_at IS NULL)
                  ORDER BY c.period, c.user_id
                  FOR UPDATE OF c`,
                [group.id, config.since, ecuadorMidnightUtc(today)],
            );
            const rows = rowsOf<{ id: string; user_id: string; period: string; amount: string; paid_amount: string | null; fine_amount: string | null; due_date: Date }>(due);
            if (!rows.length) {
                await client.query('COMMIT');
                return [];
            }
            // Con el cierre aprobado, el ahorro de cada socio ya es su entrega del cierre: tomarlo
            // como anticipo lo entregaría dos veces. Lo que falta lo pone el grupo y queda como
            // deuda del socio, que se cobra con «Descontar» del fondo del cierre.
            const frozen = await client.query(
                `SELECT 1 FROM annual_closeouts WHERE group_id = $1 AND status = 'frozen' LIMIT 1`,
                [group.id],
            );
            const available = frozen.rows.length ? new Map<string, SavingsAvailable>() : await this.availableSavings(client, group);
            const plan = planAdminFeeCover(rows.map((r) => ({
                chargeId: r.id,
                userId: r.user_id,
                period: r.period,
                amountCents: toCents(r.amount),
                paidCents: toCents(num(r.paid_amount) - num(r.fine_amount)),
            })), available);
            const dueById = new Map(rows.map((r) => [r.id, r.due_date]));
            for (const period of [...new Set(plan.map((i) => i.period))]) {
                const items = plan.filter((i) => i.period === period);
                const totals = payoutTotals(items);
                if (totals.totalCents <= 0) continue;
                const transactionId = await this.personalIncome(client, recipient.userId, {
                    amountCents: totals.totalCents,
                    occurredOn: today,
                    description: `Gestión de ${periodLabel(period)} — ${group.name}`.slice(0, 255),
                    notes: `${totals.paidCount} pagaron ${fromCents(totals.paidCents).toFixed(2)}; ${totals.coveredCount} cubiertos (ahorro ${fromCents(totals.savingsCents).toFixed(2)}, grupo ${fromCents(totals.fundCents).toFixed(2)}).`,
                    actor,
                });
                const payout = await client.query(
                    `INSERT INTO admin_fee_payouts (group_id, period, recipient_user_id, total, paid_total, covered_savings, covered_fund,
                                                    personal_transaction_id, paid_on, created_by, created_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11) RETURNING id`,
                    [group.id, period, recipient.userId, fromCents(totals.totalCents).toFixed(2), fromCents(totals.paidCents).toFixed(2),
                        fromCents(totals.savingsCents).toFixed(2), fromCents(totals.fundCents).toFixed(2), transactionId, today, actor, now],
                );
                const payoutId = (payout.rows[0] as { id: string }).id;
                const withIds: CreatedPayout['items'] = [];
                for (const item of items) {
                    const res = await client.query(
                        `INSERT INTO admin_fee_payout_items (payout_id, group_id, charge_id, user_id, amount, paid_before, from_fee, from_agasajo, from_fund)
                         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
                        [payoutId, group.id, item.chargeId, item.userId, fromCents(item.amountCents).toFixed(2), fromCents(item.paidBeforeCents).toFixed(2),
                            fromCents(item.fromFeeCents).toFixed(2), fromCents(item.fromAgasajoCents).toFixed(2), fromCents(item.fromFundCents).toFixed(2)],
                    );
                    withIds.push({ ...item, id: (res.rows[0] as { id: string }).id, dueDate: dueById.get(item.chargeId)! });
                }
                created.push({ id: payoutId, period, items: withIds });
            }
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        for (const payout of created) {
            await this.notify(group, recipient.fullName, payout).catch((error) =>
                this.logger.error(`Avisos de gestión ${group.name} ${payout.period}: ${error instanceof Error ? error.message : String(error)}`));
        }
        return created.map((p) => ({ id: p.id, period: p.period, total: fromCents(payoutTotals(p.items).totalCents) }));
    }

    /**
     * Ahorro libre de cada socio para cubrir la gestión, en centavos. Con bolsas de capital, el
     * dinero LIBRE de sus bolsas de cuota y agasajo (nunca lo prestado; loadBooks ya descuenta
     * los anticipos abiertos). Sin bolsas, la base pagada menos traspasos y anticipos abiertos.
     */
    private async availableSavings(client: PoolClient, group: GroupRow): Promise<Map<string, SavingsAvailable>> {
        const out = new Map<string, SavingsAvailable>();
        if (usesCapitalBooks(group.capital_books) && this.capital) {
            const books = await this.capital.loadBooks(client, group.id);
            for (const [userId, buckets] of Object.entries(books.members)) {
                out.set(userId, { fee: Math.max(0, buckets.fee.free), agasajo: Math.max(0, buckets.agasajo.free) });
            }
            return out;
        }
        const res = await client.query(
            `WITH paid AS (
                SELECT c.user_id, c.type,
                       SUM(GREATEST(0, COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0) - COALESCE(o.given, 0))) AS net
                  FROM charges c
                  LEFT JOIN (SELECT from_charge_id, SUM(amount) AS given FROM internal_transfers WHERE group_id = $1 GROUP BY 1) o ON o.from_charge_id = c.id
                 WHERE c.group_id = $1 AND c.type IN ('fee', 'agasajo')
                 GROUP BY 1, 2),
             adv AS (
                SELECT user_id, SUM(fee_out) AS fee, SUM(agasajo_out) AS agasajo FROM admin_fee_advances WHERE group_id = $1 GROUP BY 1),
             -- Ahorro de cuota ya usado para pagar egresos no oficiales (docs/pago-de-egreso-con-ahorro.md).
             spent AS (
                SELECT lp.savings_user_id AS user_id, SUM(lp.amount) AS fee
                  FROM liquidity_movement_payments lp JOIN liquidity_movements lm ON lm.id = lp.movement_id
                 WHERE lm.group_id = $1 AND lp.savings_user_id IS NOT NULL GROUP BY 1)
             SELECT p.user_id, p.type,
                    (p.net - CASE WHEN p.type = 'fee' THEN COALESCE(a.fee, 0) + COALESCE(s.fee, 0) ELSE COALESCE(a.agasajo, 0) END)::text AS free
               FROM paid p LEFT JOIN adv a ON a.user_id = p.user_id LEFT JOIN spent s ON s.user_id = p.user_id`,
            [group.id],
        );
        for (const row of rowsOf<{ user_id: string; type: 'fee' | 'agasajo'; free: string }>(res)) {
            const current = out.get(row.user_id) ?? { fee: 0, agasajo: 0 };
            current[row.type] = Math.max(0, toCents(row.free));
            out.set(row.user_id, current);
        }
        return out;
    }

    private async personalIncome(client: PoolClient, userId: string, input: {
        amountCents: number; occurredOn: string; description: string; notes: string; actor: string;
    }): Promise<string> {
        await client.query(
            `INSERT INTO personal_categories (user_id, kind, name, color) VALUES ($1, 'income', $2, '#0F8FA6')
             ON CONFLICT (user_id, kind, name) DO NOTHING`,
            [userId, PERSONAL_CATEGORY],
        );
        const category = await client.query(
            `SELECT id FROM personal_categories WHERE user_id = $1 AND kind = 'income' AND name = $2`, [userId, PERSONAL_CATEGORY]);
        const res = await client.query(
            `INSERT INTO personal_transactions (user_id, category_id, kind, amount, occurred_on, description, notes, created_by)
             VALUES ($1, $2, 'income', $3, $4::date, $5, $6, $7) RETURNING id`,
            [userId, (category.rows[0] as { id: string } | undefined)?.id ?? null, fromCents(input.amountCents).toFixed(2),
                input.occurredOn, input.description, input.notes, `gestion:${input.actor}`.slice(0, 100)],
        );
        return (res.rows[0] as { id: string }).id;
    }

    // ── Avisos ───────────────────────────────────────────────────────────────────────────

    private async notify(group: GroupRow, recipientName: string, payout: CreatedPayout): Promise<void> {
        if (!this.queue) return;
        const covered = payout.items.filter((i) => i.paidBeforeCents < i.amountCents);
        if (covered.length) {
            const contacts = await loadNoticeRecipients(this.db, group.id, [...new Set(covered.map((i) => i.userId))]);
            const pending: Array<{ reader: NoticeRecipient; key: string; userId: string; item: CreatedPayout['items'][number]; entry: AdminFeeCoverEntry }> = [];
            for (const item of covered) {
                for (const reader of contacts.get(item.userId) ?? []) {
                    pending.push({
                        reader,
                        key: `admin-fee-cover:${item.id}${reader.route === 'head' ? ':head' : ''}`,
                        userId: item.userId,
                        item,
                        entry: {
                            firstName: reader.isSoma ? 'SOMA' : reader.memberFirstName,
                            own: reader.route === 'own' && !reader.isSoma,
                            period: item.period,
                            amount: fromCents(item.amountCents),
                            fromSavings: fromCents(item.fromFeeCents + item.fromAgasajoCents),
                            fromFund: fromCents(item.fromFundCents),
                        },
                    });
                }
            }
            for (const batch of groupByPhone(pending)) {
                const [only] = batch.items;
                const text = batch.items.length === 1
                    ? buildAdminFeeCoverMessage({
                        ...greetingFields(only.reader), groupName: group.name, period: only.item.period, dueDate: only.item.dueDate,
                        amount: only.entry.amount, fromSavings: only.entry.fromSavings, fromFund: only.entry.fromFund,
                    })
                    : buildAdminFeeCoverFamilyMessage({ recipientName: batch.recipientFirstName, groupName: group.name, entries: batch.items.map((i) => i.entry) });
                await this.send(batch.phone, text, 'admin_fee_cover', group.id, batch.items.map((i) => ({ key: i.key, userId: i.userId, memberName: i.entry.firstName })));
            }
        }
        const adminPhone = await adminTarget(this.adminChannel);
        if (adminPhone) {
            const t = payoutTotals(payout.items);
            await this.send(adminPhone, buildAdminFeePayoutAdminMessage({
                groupName: group.name, period: payout.period, recipientName,
                total: fromCents(t.totalCents), paid: fromCents(t.paidCents), paidCount: t.paidCount,
                savings: fromCents(t.savingsCents), fund: fromCents(t.fundCents), coveredCount: t.coveredCount,
            }), 'admin_fee_payout', group.id, [{ key: `admin-fee-payout:${payout.id}`, userId: null, memberName: null }]);
        }
    }

    // notification_logs primero, con clave única: repetir nunca duplica un mensaje.
    private async send(phone: string, text: string, subtype: string, groupId: string,
        parts: Array<{ key: string; userId: string | null; memberName: string | null }>): Promise<boolean> {
        if (!this.queue) return false;
        const logIds: string[] = [];
        for (const part of parts) {
            const log = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
                 VALUES ($1, $2, $3, $4, 'custom', $5, $6, 'queued', $7)
                 ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING
                 RETURNING id`,
                [groupId, part.userId, part.memberName, phone, subtype, text, part.key],
            );
            if (log.rows.length) logIds.push((log.rows[0] as { id: string }).id);
        }
        if (!logIds.length) return false;
        await this.queue.enqueue(phone, text, async () => { }, { logIds });
        return true;
    }

    // ── Panel (modal de Gestión) ─────────────────────────────────────────────────────────

    async overview(groupId: string, now = new Date()) {
        const group = await this.group(groupId);
        const config = adminFeePayoutConfig(group.modules_config);
        const raw = (group.modules_config as { adminFeePayout?: { recipientUserId?: string; since?: string } } | null)?.adminFeePayout ?? {};
        const [profiles, payouts, items, next] = await Promise.all([
            this.db.query(
                `SELECT p.user_id, ${fullNameSql('u')} AS full_name FROM personal_profiles p JOIN users u ON u.id = p.user_id
                  WHERE p.is_active ORDER BY 2`),
            this.db.query(
                `SELECT p.id, p.period, p.total, p.paid_total, p.covered_savings, p.covered_fund, p.paid_on::text AS paid_on,
                        p.created_at, p.reversed_at, p.reverse_reason, ${fullNameSql('u')} AS recipient_name
                   FROM admin_fee_payouts p JOIN users u ON u.id = p.recipient_user_id
                  WHERE p.group_id = $1 ORDER BY p.period DESC, p.created_at DESC`,
                [group.id]),
            this.db.query(
                `SELECT i.id, i.payout_id, i.charge_id, i.user_id, ${fullNameSql('u')} AS full_name, i.amount, i.paid_before,
                        i.from_fee, i.from_agasajo, i.from_fund, i.reversed_at,
                        COALESCE(a.deficit, 0) AS outstanding, COALESCE(a.fee_out, 0) + COALESCE(a.agasajo_out, 0) AS outstanding_savings,
                        COALESCE(a.fund_out, 0) AS outstanding_fund
                   FROM admin_fee_payout_items i
                   JOIN users u ON u.id = i.user_id
                   LEFT JOIN admin_fee_advances a ON a.item_id = i.id
                  WHERE i.group_id = $1 ORDER BY 5`,
                [group.id]),
            this.db.query(
                `SELECT MIN(c.due_date) AS due FROM charges c
                  WHERE c.group_id = $1 AND c.type = 'adminFee' AND c.amount > 0 AND ($2::text IS NULL OR c.period >= $2)
                    AND NOT EXISTS (SELECT 1 FROM admin_fee_payout_items i WHERE i.charge_id = c.id AND i.reversed_at IS NULL)`,
                [group.id, config.since]),
        ]);
        const byPayout = new Map<string, unknown[]>();
        for (const row of rowsOf<Record<string, unknown>>(items)) {
            const list = byPayout.get(String(row.payout_id)) ?? [];
            list.push({
                id: row.id,
                chargeId: row.charge_id,
                userId: row.user_id,
                fullName: row.full_name,
                amount: num(row.amount),
                paidBefore: num(row.paid_before),
                fromFee: num(row.from_fee),
                fromAgasajo: num(row.from_agasajo),
                fromFund: num(row.from_fund),
                outstanding: row.reversed_at ? 0 : num(row.outstanding),
                outstandingSavings: row.reversed_at ? 0 : num(row.outstanding_savings),
                outstandingFund: row.reversed_at ? 0 : num(row.outstanding_fund),
            });
            byPayout.set(String(row.payout_id), list);
        }
        const nextDue = (next.rows[0] as { due: Date | null } | undefined)?.due ?? null;
        return {
            config: { enabled: config.enabled, recipientUserId: raw.recipientUserId ?? null, since: raw.since ?? null },
            cycleYear: group.cycle_year,
            recipients: rowsOf<{ user_id: string; full_name: string }>(profiles).map((p) => ({ userId: p.user_id, fullName: p.full_name })),
            // El corte es el día siguiente al vencimiento (desde las 8:00 de Ecuador).
            nextCutAfter: nextDue,
            today: ecuadorToday(now),
            payouts: rowsOf<Record<string, unknown>>(payouts).map((p) => ({
                id: p.id,
                period: p.period,
                total: num(p.total),
                paid: num(p.paid_total),
                coveredSavings: num(p.covered_savings),
                coveredFund: num(p.covered_fund),
                paidOn: p.paid_on,
                createdAt: p.created_at,
                reversedAt: p.reversed_at,
                reverseReason: p.reverse_reason,
                recipientName: p.recipient_name,
                items: byPayout.get(String(p.id)) ?? [],
            })),
        };
    }

    async setConfig(groupId: string, input: { enabled: boolean; recipientUserId?: string | null; since?: string | null }, actor?: string) {
        const group = await this.group(groupId);
        const recipientUserId = input.recipientUserId || null;
        const since = input.since || null;
        if (since && !new RegExp(`^${group.cycle_year}-(0[1-9]|1[0-2])$`).test(since)) {
            throw new BadRequestException(`El primer mes debe ser un mes del ciclo ${group.cycle_year}`);
        }
        if (input.enabled) {
            if (!recipientUserId || !since) throw new BadRequestException('Elige la cuenta personal que recibe la gestión y desde qué mes');
            if (!(await this.recipient(recipientUserId))) throw new BadRequestException('Esa cuenta personal no existe o está inactiva');
            if (!(group.modules_config as { adminFee?: { enabled?: boolean } } | null)?.adminFee?.enabled) {
                throw new BadRequestException('La cuota de gestión no está activa en este grupo');
            }
        }
        const value: AdminFeePayoutConfig = { enabled: input.enabled, recipientUserId, since };
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            await client.query(
                `UPDATE savings_groups SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{adminFeePayout}', $2::jsonb) WHERE id = $1`,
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

    /**
     * Revierte una liquidación: anula el ingreso personal y libera sus cargos (el ahorro tomado
     * vuelve). Si el pago sigue encendido, el próximo corte los vuelve a liquidar con los datos
     * de ese momento.
     */
    async reverse(groupId: string, payoutId: string, reason: string, actor = 'admin', now = new Date()) {
        const group = await this.group(groupId);
        const why = String(reason || '').trim();
        if (why.length < 5) throw new BadRequestException('Escribe el motivo de la reversión');
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`capital:${group.id}`]);
            const res = await client.query(
                `SELECT id, personal_transaction_id, reversed_at FROM admin_fee_payouts WHERE id = $1 AND group_id = $2 FOR UPDATE`,
                [payoutId, group.id]);
            const payout = res.rows[0] as { id: string; personal_transaction_id: string | null; reversed_at: Date | null } | undefined;
            if (!payout) throw new NotFoundException('Liquidación no encontrada');
            if (payout.reversed_at) throw new ConflictException('Esta liquidación ya fue revertida');
            await client.query(
                `UPDATE admin_fee_payouts SET reversed_at = $4, reversed_by = $2, reverse_reason = $3 WHERE id = $1`,
                [payout.id, actor, why.slice(0, 500), now]);
            await client.query(`UPDATE admin_fee_payout_items SET reversed_at = $2 WHERE payout_id = $1`, [payout.id, now]);
            if (payout.personal_transaction_id) {
                await client.query(
                    `UPDATE personal_transactions SET voided_at = $4, voided_by = $2, void_reason = $3, updated_at = NOW()
                      WHERE id = $1 AND voided_at IS NULL`,
                    [payout.personal_transaction_id, String(actor).slice(0, 100), `Liquidación de gestión revertida: ${why}`.slice(0, 500), now]);
            }
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        return { success: true };
    }

    private async group(groupId: string): Promise<GroupRow> {
        const res = await this.db.query(
            `SELECT id, name, cycle_year, capital_books, modules_config FROM savings_groups WHERE id::text = $1 OR slug = $1`, [groupId]);
        const group = res.rows[0] as GroupRow | undefined;
        if (!group) throw new NotFoundException('Grupo no encontrado');
        return group;
    }

    private async recipient(userId: string): Promise<{ userId: string; fullName: string } | null> {
        const res = await this.db.query(
            `SELECT p.user_id, ${fullNameSql('u')} AS full_name FROM personal_profiles p JOIN users u ON u.id = p.user_id
              WHERE p.user_id = $1 AND p.is_active`, [userId]);
        const row = res.rows[0] as { user_id: string; full_name: string } | undefined;
        return row ? { userId: row.user_id, fullName: row.full_name } : null;
    }
}
