import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { roundMoney } from '../common/money';
import { fullNameSql } from '../common/member-name';
import { adminFeeAdvancesByUser } from '../capital/admin-fee-advances';
import { liquiditySavingsUsedByUser } from '../capital/liquidity-savings-used';
import type { Queryable } from '../capital/group-cash';
import { distributeLiquidityPayment, type PendingMovement } from './liquidity-payment';
import { availableFeeSavings, savingsPaymentBlocker } from './liquidity-savings';

interface GroupRow { id: string; cycle_year: number; capital_books: boolean | null }

export interface SavingsSource { userId: string; fullName: string; available: number }

/**
 * Pagar egresos no oficiales (Detalle de Capital) con el ahorro de cuota de un socio
 * (docs/pago-de-egreso-con-ahorro.md). El abono queda en `liquidity_movement_payments` con
 * `savings_user_id`: el egreso se marca pagado, pero no entra efectivo a la caja (ese dinero ya
 * estaba en ella), y el cierre anual le entrega a ese socio menos ahorro de cuota.
 */
@Injectable()
export class LiquiditySavingsService {
    constructor(private readonly db: DatabaseService) {}

    /** Reloj real (nunca el simulado: es una escritura de dinero). Las pruebas lo reemplazan. */
    now: () => Date = () => new Date();

    private async group(q: Queryable, slugOrId: string): Promise<GroupRow> {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        const res = await q.query(
            `SELECT id, cycle_year, capital_books FROM savings_groups WHERE ${isUuid ? 'id = $1::uuid' : 'slug = $1'}`,
            [slugOrId],
        );
        const group = res.rows[0] as GroupRow | undefined;
        if (!group) throw new NotFoundException('Grupo no encontrado');
        return group;
    }

    private async blocker(q: Queryable, group: GroupRow): Promise<string | null> {
        const res = await q.query('SELECT status FROM annual_closeouts WHERE group_id = $1 AND year = $2', [group.id, group.cycle_year]);
        const status = (res.rows[0] as { status: string } | undefined)?.status ?? null;
        return savingsPaymentBlocker({ cycleYear: Number(group.cycle_year), capitalBooks: group.capital_books === true, closeoutStatus: status, now: this.now() });
    }

    /** Ahorro de cuota disponible de cada socio del grupo (mismo cálculo que el cierre). */
    private async available(q: Queryable, group: GroupRow, userId?: string): Promise<SavingsSource[]> {
        const res = await q.query(
            `SELECT gm.user_id, ${fullNameSql('u')} AS full_name,
                    COALESCE((SELECT SUM(GREATEST(
                        COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)
                        - COALESCE((SELECT SUM(it.amount) FROM internal_transfers it WHERE it.from_charge_id = c.id), 0), 0))
                      FROM charges c
                     WHERE c.group_id = gm.group_id AND c.user_id = gm.user_id AND c.type = 'fee' AND c.period <= $2), 0)::text AS refundable
               FROM group_members gm JOIN users u ON u.id = gm.user_id
              WHERE gm.group_id = $1 ${userId ? 'AND gm.user_id = $3' : ''}
              ORDER BY full_name`,
            userId ? [group.id, `${group.cycle_year}-12`, userId] : [group.id, `${group.cycle_year}-12`],
        );
        const advances = await adminFeeAdvancesByUser(q, group.id);
        const used = await liquiditySavingsUsedByUser(q, group.id);
        return (res.rows as { user_id: string; full_name: string; refundable: string }[]).map((row) => ({
            userId: row.user_id,
            fullName: row.full_name,
            available: availableFeeSavings(Number(row.refundable), advances.get(row.user_id)?.fee ?? 0, used.get(row.user_id) ?? 0),
        }));
    }

    /** Para el selector «¿Quién paga con su ahorro?»: si se puede hoy y cuánto tiene cada socio. */
    async sources(slugOrId: string) {
        const group = await this.group(this.db, slugOrId);
        const reason = await this.blocker(this.db, group);
        const members = reason ? [] : (await this.available(this.db, group)).filter((m) => m.available > 0);
        return { allowed: !reason, reason, members };
    }

    async pay(slugOrId: string, body: { movementIds: string[]; userId: string; amount?: number }, actor: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const group = await this.group(client, slugOrId);
            // Mismo candado que todo lo que mueve ahorro o caja del grupo (bolsas, depósitos, gestión).
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`capital:${group.id}`]);
            const reason = await this.blocker(client, group);
            if (reason) throw new BadRequestException(reason);

            const ids = [...new Set(body.movementIds)];
            const res = await client.query(
                `SELECT id, type, amount, paid_amount, date, created_at
                   FROM liquidity_movements
                  WHERE group_id = $1 AND id = ANY($2::uuid[])
                  ORDER BY date, created_at, id
                  FOR UPDATE`,
                [group.id, ids],
            );
            const rows = res.rows as Array<PendingMovement & { type: string }>;
            if (rows.length !== ids.length) throw new BadRequestException('Algún egreso no existe o es de otro grupo');
            if (rows.some((r) => r.type !== 'out')) throw new BadRequestException('Solo se pagan egresos');
            const plan = distributeLiquidityPayment(rows, body.amount ?? 0);
            if (plan.pending <= 0) throw new BadRequestException('Estos egresos ya están pagados');
            if (plan.excess > 0) throw new BadRequestException(`El pago pasa de lo pendiente: se deben $${plan.pending.toFixed(2)}`);

            const [source] = await this.available(client, group, body.userId);
            if (!source) throw new BadRequestException('Esa persona no es socia de este grupo');
            if (plan.applied > source.available + 0.004) {
                throw new ConflictException(`${source.fullName} solo tiene $${source.available.toFixed(2)} de ahorro de cuota disponible`);
            }

            const byId = new Map(rows.map((r) => [r.id, r]));
            for (const share of plan.shares) {
                const finalPaid = roundMoney(Number(byId.get(share.id)!.paid_amount) + share.amount);
                await client.query('UPDATE liquidity_movements SET paid_amount = $1 WHERE id = $2', [finalPaid, share.id]);
                await client.query(
                    `INSERT INTO liquidity_movement_payments (movement_id, amount, paid_at, savings_user_id, created_by)
                     VALUES ($1, $2, NOW(), $3, $4)`,
                    [share.id, share.amount, body.userId, actor || null],
                );
            }
            await client.query('COMMIT');
            return {
                applied: plan.applied,
                pendingBefore: plan.pending,
                shares: plan.shares,
                payer: source.fullName,
                savingsLeft: roundMoney(source.available - plan.applied),
            };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /** Deshace un abono hecho con ahorro (p. ej. se eligió al socio equivocado). */
    async undo(paymentId: string) {
        const client: PoolClient = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const found = await client.query(
                `SELECT p.id, p.amount, p.movement_id, m.group_id
                   FROM liquidity_movement_payments p JOIN liquidity_movements m ON m.id = p.movement_id
                  WHERE p.id = $1 AND p.savings_user_id IS NOT NULL`,
                [paymentId],
            );
            const payment = found.rows[0] as { id: string; amount: string; movement_id: string; group_id: string } | undefined;
            if (!payment) throw new NotFoundException('Ese abono con ahorro no existe');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`capital:${payment.group_id}`]);
            const group = await this.group(client, payment.group_id);
            const closeout = await client.query('SELECT status FROM annual_closeouts WHERE group_id = $1 AND year = $2', [group.id, group.cycle_year]);
            if ((closeout.rows[0] as { status: string } | undefined)?.status === 'frozen') {
                throw new BadRequestException('El cierre del ciclo ya está aprobado: este abono ya no se puede deshacer.');
            }
            const moved = await client.query('SELECT paid_amount FROM liquidity_movements WHERE id = $1 FOR UPDATE', [payment.movement_id]);
            const paid = Number((moved.rows[0] as { paid_amount: string }).paid_amount);
            await client.query('UPDATE liquidity_movements SET paid_amount = $1 WHERE id = $2',
                [roundMoney(Math.max(0, paid - Number(payment.amount))), payment.movement_id]);
            await client.query('DELETE FROM liquidity_movement_payments WHERE id = $1', [payment.id]);
            await client.query('COMMIT');
            return { undone: Number(payment.amount) };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }
}
