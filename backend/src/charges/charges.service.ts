import { fromCents, roundMoney, toCents } from '../common/money';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, Optional } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { HumanizationService } from '../humanization/humanization.service';
import { checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, computeFineBase, ecuadorPeriodKey, ecuadorYMD } from '../notifications/fine-utils';
import { buildClosureReportMessage } from './closure-report';
import { CapitalBooksService } from '../capital/capital-books.service';
import { liquiditySavingsUsedByUser } from '../capital/liquidity-savings-used';
import { adminFeeAdvancesByUser } from '../capital/admin-fee-advances';
import { buildReceiptConfirmationMessage, buildVoucherReversalMessage, nextDueFrom, suspendedMonthsLeft, type NoticeReader } from '../messaging/message-catalog';
import { greetingFields, noticeRecipientsFor, loadNoticeRecipients, groupByPhone, joinNames } from '../messaging/recipients';
import { greetingNameSql } from '../common/member-name';

// Redondea a centavos justo después de sumar/restar montos en punto flotante. Sin esto,
// acumular varios pagos parciales (ej. 33.33 + 33.33 + 33.34) puede dar un resultado
// microscópicamente distinto del total exacto (ej. 99.99999999999999 en vez de 100), lo
// que hace que "pagado >= total" falle y el cargo quede en 'partial' para siempre aunque
// esté saldado en la práctica.
export const roundCents = roundMoney;

export interface BatchPaymentInput {
    charges: { id: string, amount: number, fine?: number }[],
    voucherUrl?: string | null,
    notes: string,
    paidAt: string,
    transactionId?: string,
    originName?: string,
    originAccount?: string,
    destinationName?: string,
    destinationAccount?: string,
    bankName?: string,
    rawText?: string,
    groupId?: string,
    intakeId?: string,
    receiptDate?: string,
    // Pago registrado a mano (sin comprobante de WhatsApp): avisar al socio por WhatsApp de
    // lo que pagó y lo que le falta. Con intakeId el aviso sale siempre (ya existía).
    notifyMember?: boolean,
    // Solo lo setea AutoApplyService (Fase 8B) -- distingue en vouchers.source un pago
    // que de verdad se aplicó sin intervención humana, de uno que el admin confirmó a
    // mano desde el panel aunque haya venido de un comprobante de WhatsApp
    // (source='whatsapp_auto' de siempre). Necesario para el tope diario de seguridad
    // y para el panel de Eventos (Fase 8G), que quiere distinguir ambos casos.
    autoApplied?: boolean
}

@Injectable()
export class ChargesService implements OnApplicationBootstrap {
    private readonly logger = new Logger(ChargesService.name);

    private readonly capital: CapitalBooksService;

    constructor(
        private db: DatabaseService,
        private notificationQueue: NotificationQueueService,
        private humanization: HumanizationService,
        // Sin estado (solo usa db); si un test construye el servicio sin él, se crea uno.
        @Optional() capital?: CapitalBooksService,
    ) {
        this.capital = capital ?? new CapitalBooksService(db);
    }

    async onApplicationBootstrap(): Promise<void> {
        await this.dispatchReceiptNotifications();
    }

    @Cron('*/1 * * * *', { name: 'receipt-confirmation-outbox' })
    async dispatchReceiptNotifications(): Promise<void> {
        try {
            const jobs = await this.db.query(`WITH pending AS (
                SELECT voucher_id FROM receipt_notification_outbox WHERE completed_at IS NULL AND attempts<5
                  AND next_attempt_at<=NOW() AND (lease_until IS NULL OR lease_until<NOW())
                ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED
              ) UPDATE receipt_notification_outbox o SET attempts=attempts+1,lease_until=NOW()+INTERVAL '5 minutes'
                FROM pending p WHERE o.voucher_id=p.voucher_id RETURNING o.*`);
            for (const job of jobs.rows) {
                try {
                    await this.notifyReceiptStatus(job.intake_id,job.group_id,job.voucher_id);
                    await this.db.query(`UPDATE receipt_notification_outbox SET completed_at=NOW(),lease_until=NULL,error=NULL WHERE voucher_id=$1`, [job.voucher_id]);
                } catch (cause) {
                    await this.db.query(`UPDATE receipt_notification_outbox SET lease_until=NULL,error=$2,
                        next_attempt_at=NOW()+(LEAST(3600,60*power(2,attempts))*INTERVAL '1 second') WHERE voucher_id=$1`,
                        [job.voucher_id,cause instanceof Error?cause.message:'Error generando confirmación']);
                }
            }
        } catch (cause) { this.logger.error('No se pudo recuperar las confirmaciones de pago',cause); }
    }

    async createBulkCharges(charges: any[]) {
        if (!charges.length) return { created: 0, charges: [] };

        // Solo se validan aquí los aportes regulares; las cuotas de préstamo tampoco pasan
        // de diciembre, pero eso lo controla LoansService (assertLoanWithinCycle).
        const recurring = charges.filter(c => ['fee', 'Cuota', 'agasajo', 'Agasajo', 'adminFee', 'admin_fee'].includes(c.type || 'fee'));
        for (const groupId of new Set(recurring.map(c => c.group_id))) {
            const group = await this.db.query('SELECT cycle_year FROM savings_groups WHERE id = $1', [groupId]);
            const cycleYear = Number(group.rows[0]?.cycle_year);
            if (!Number.isInteger(cycleYear) || recurring.some(c => c.group_id === groupId &&
                !new RegExp(`^${cycleYear}-(0[1-9]|1[0-2])$`).test(String(c.period)))) {
                throw new BadRequestException('Los aportes deben pertenecer al año del ciclo del grupo');
            }
        }

        const client = await this.db.getClient();
        try {

            await client.query('BEGIN');

            console.log(`Starting Smart Bulk Charge Generation for ${charges.length} items...`);

            // Use INSERT ... ON CONFLICT to avoid duplicates and preserve PAID charges
            // We use DO UPDATE SET only if the status is 'pending'

            const results = [];
            for (const c of charges) {
                const query = `
                    INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, created_at)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
                    ON CONFLICT (group_id, user_id, period, type) 
                    DO NOTHING
                    RETURNING *;
                `;
                const res = await client.query(query, [
                    c.group_id,
                    c.user_id,
                    c.type || 'fee',
                    c.amount,
                    c.due_date,
                    c.period,
                    c.status || 'pending'
                ]);
                if (res.rows[0]) {
                    results.push(res.rows[0]);
                }
            }

            await client.query('COMMIT');
            console.log(`Smart Bulk Generation Complete. ${results.length} charges processed (new or updated).`);

            return { created: results.length, charges: results };

        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error in smart bulk charges creation:', error);
            throw error;
        } finally {
            client.release();
        }
    }

    // "Eliminar cuotas" del modal de Aportes: deshace una generación de cuotas del mes.
    // Antes era `DELETE FROM charges WHERE group_id AND period` a secas: borraba TODO el
    // mes (cuotas de préstamo, actividades extra, multas congeladas) y también cargos ya
    // pagados -- voucher_allocations cae en cascada, así que el dinero cobrado desaparecía
    // de los reportes y el comprobante quedaba huérfano. Ahora solo toca cuotas recurrentes
    // (fee/agasajo/gestión) sin ningún dinero aplicado; las que tienen pagos se reportan
    // en `skipped` y se resuelven borrando antes su comprobante, como en deleteCharge.
    async deleteMonthlyCharges(groupId: string, period: string, types?: string[]): Promise<{ deleted: number; skipped: number }> {
        // `types` limita qué conceptos se borran (p. ej. solo la cuota de diciembre,
        // dejando la gestión). Nunca amplía la lista: préstamos, multas y actividades
        // no se borran desde aquí.
        const allowed = ['fee', 'agasajo', 'adminFee', 'admin_fee'];
        const requested = types?.length ? types.filter((t) => allowed.includes(t)) : allowed;
        if (types?.length && requested.length !== types.length) {
            throw new BadRequestException('Solo se pueden eliminar cuotas, agasajo o gestión');
        }
        if (requested.includes('adminFee') && !requested.includes('admin_fee')) requested.push('admin_fee');
        const result = await this.db.query(
            `WITH candidates AS (
                SELECT c.id,
                       (COALESCE(c.paid_amount, 0) <> 0
                        OR EXISTS (SELECT 1 FROM voucher_allocations va WHERE va.charge_id = c.id)
                        OR EXISTS (SELECT 1 FROM internal_transfers it WHERE it.to_charge_id = c.id OR it.from_charge_id = c.id)
                        -- Gestión ya entregada a la administración (docs/pago-de-gestion.md).
                        OR EXISTS (SELECT 1 FROM admin_fee_payout_items ap WHERE ap.charge_id = c.id)
                       ) AS has_money
                FROM charges c
                WHERE c.group_id = $1 AND c.period = $2
                  AND c.type = ANY($3::text[])
                FOR UPDATE OF c
            ), removed AS (
                DELETE FROM charges WHERE id IN (SELECT id FROM candidates WHERE NOT has_money) RETURNING id
            )
            SELECT (SELECT COUNT(*) FROM removed)::int AS deleted,
                   (SELECT COUNT(*) FROM candidates WHERE has_money)::int AS skipped`,
            [groupId, period, requested]
        );
        const { deleted, skipped } = result.rows[0];
        this.logger.log(`Cuotas ${period} del grupo ${groupId}: ${deleted} eliminadas, ${skipped} con pagos conservadas`);
        return { deleted, skipped };
    }



    async getVouchersByCharge(chargeId: string) {
        const query = `
            SELECT v.*, va.amount as allocated_amount, va.id as allocation_id
            FROM vouchers v
            JOIN voucher_allocations va ON v.id = va.voucher_id
            WHERE va.charge_id = $1
            ORDER BY v.created_at DESC
        `;
        const result = await this.db.query(query, [chargeId]);
        return result.rows;
    }

    async updateDueDateByPeriod(groupId: string, period: string, dueDate: string, types?: string[]) {
        console.log(`Updating due date for group ${groupId}, period ${period} to ${dueDate} (Types: ${types?.join(', ') || 'ALL'})`);

        let query = 'UPDATE charges SET due_date = $1, updated_at = NOW() WHERE group_id = $2 AND period = $3';
        const params: any[] = [dueDate, groupId, period];

        if (types && types.length > 0) {
            query += ' AND type = ANY($4)';
            params.push(types);
        }

        query += ' RETURNING *';

        const result = await this.db.query(query, params);
        return { updated: (result as any).rowCount };
    }

    async deleteCharge(chargeId: string) {
        // Un cargo con pagos ya aplicados no se puede borrar directo -- dejaría el
        // voucher_allocations (y el voucher) huérfano, invisible para Historial/Eventos
        // aunque el dinero sí se haya cobrado. Hay que borrar el voucher primero (que
        // sí revierte el cargo correctamente vía deleteVoucherById) y recién ahí este
        // cargo queda sin allocations y se puede borrar.
        // FOR UPDATE: los pagos bloquean el cargo igual, así un pago que llega en ese
        // instante no se pierde en la cascada del DELETE.
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query('SELECT id FROM charges WHERE id = $1 FOR UPDATE', [chargeId]);
            const allocRes = await client.query(
                `SELECT 1 WHERE EXISTS (SELECT 1 FROM voucher_allocations WHERE charge_id = $1)
                             OR EXISTS (SELECT 1 FROM internal_transfers WHERE from_charge_id = $1 OR to_charge_id = $1)
                             OR EXISTS (SELECT 1 FROM admin_fee_payout_items WHERE charge_id = $1)`,
                [chargeId],
            );
            if (allocRes.rows.length > 0) {
                throw new ConflictException('Este cargo ya tiene un pago, un traspaso de ahorro o una entrega de gestión registrada. Elimina el comprobante desde Historial, deshaz la liquidación en Suspensión o revierte la entrega de gestión antes de borrar el cargo.');
            }
            await client.query('DELETE FROM charges WHERE id = $1', [chargeId]);
            await client.query('COMMIT');
            return { success: true };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    // Transaccional con FOR UPDATE (auditoría, hallazgo real: antes corría con queries
    // sueltas sin lock, igual que el resto de mutaciones de este archivo debería). Sin
    // esto, dos borrados concurrentes del mismo voucher -- o un borrado que coincide
    // con un pago nuevo aplicándose al mismo cargo -- podían pisarse al leer/escribir
    // paid_amount, y un fallo a mitad del bucle dejaba cargos parcialmente revertidos
    // sin ningún rollback.
    async deleteVoucherById(id: string, reason?: string, deletedBy?: string): Promise<{ success: boolean }> {
        const client = await this.db.getClient();
        let deleted: { groupId: string | null; amountByUser: Map<string, number> };
        try {
            await client.query('BEGIN');
            deleted = await this.deleteVoucherWithClient(client, id, reason, deletedBy);
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            this.logger.error(`Error al borrar voucher ${id}`, error as Error);
            throw error;
        } finally {
            client.release();
        }

        this.logger.log(`Voucher ${id} eliminado (${deleted.amountByUser.size} miembro(s) afectado(s))`);

        // Avisa a CADA miembro afectado, UN mensaje por teléfono -- fire-and-forget, nunca debe
        // hacer fallar el borrado que ya se aplicó.
        this.notifyVoucherDeletedByPhone(deleted.groupId, deleted.amountByUser, reason).catch((err) => {
            this.logger.error(`Fallo al notificar borrado de voucher ${id}`, err);
        });

        return { success: true };
    }

    /**
     * Borra un comprobante y reabre lo que pagó, dentro de la transacción de quien llama. Un
     * comprobante que paga con el fondo del cierre (docs/fondo-del-cierre.md) solo se borra
     * revirtiendo ese descuento (`fromCloseoutFund`): si no, el fondo quedaría descontado por
     * cargos que vuelven a estar pendientes.
     */
    async deleteVoucherWithClient(
        client: PoolClient, id: string, reason?: string, deletedBy?: string, options: { fromCloseoutFund?: boolean } = {},
    ): Promise<{ groupId: string | null; amountByUser: Map<string, number> }> {
        // Un voucher puede cubrir cargos de más de un miembro (pago conjunto de
        // familia, o "sum-agasajo-" que agrupa varios cargos) -- se audita y notifica a
        // CADA miembro afectado, no solo al primero.
        const amountByUser = new Map<string, number>();
        let groupId: string | null = null;
        let voucherAmount = 0;

        {
            const voucherRes = await client.query('SELECT * FROM vouchers WHERE id = $1 FOR UPDATE', [id]);
            if (voucherRes.rows.length === 0) {
                throw new NotFoundException('Voucher not found');
            }
            if (!options.fromCloseoutFund) {
                const fund = await client.query(
                    `SELECT EXISTS (SELECT 1 FROM annual_closeout_payouts WHERE voucher_id = $1 AND reversed_at IS NULL) AS fund`, [id],
                );
                if ((fund.rows[0] as { fund?: boolean } | undefined)?.fund === true) {
                    throw new ConflictException('Este pago se hizo con el fondo del cierre: revierte el descuento desde el cierre del ciclo (Entregas).');
                }
            }
            if (!options.fromCloseoutFund) {
                // Las entregas del cierre salen de la foto que se tomó al aprobarlo: un pago que ya
                // estaba ahí no se puede borrar, o se entregaría dinero que nunca entró a la caja.
                // Un pago que llegó después de aprobar no está en la foto y se borra normal.
                const counted = await client.query(
                    `SELECT ac.year FROM annual_closeouts ac JOIN vouchers v ON v.group_id = ac.group_id
                      WHERE v.id = $1 AND ac.status = 'frozen' AND ac.frozen_at IS NOT NULL AND v.created_at <= ac.frozen_at
                      LIMIT 1`,
                    [id],
                );
                if (counted.rows.length) {
                    throw new ConflictException(
                        `El cierre ${(counted.rows[0] as { year: number }).year} ya está aprobado y cuenta este pago: borrarlo haría entregar dinero que no entró a la caja.`,
                    );
                }
            }
            const voucher = voucherRes.rows[0];
            groupId = voucher.group_id || null;
            voucherAmount = Number(voucher.amount);

            const allocationsRes = await client.query('SELECT * FROM voucher_allocations WHERE voucher_id = $1', [id]);
            await this.assertExtraSavingsDepositRemovable(client, allocationsRes.rows as Array<{ charge_id: string; amount: string; fine_amount: string | null }>);
            await this.assertSavingsNotUsed(client, allocationsRes.rows as Array<{ charge_id: string; amount: string; fine_amount: string | null }>);
            const emptiedExtraSavings: string[] = [];

            for (const allocation of allocationsRes.rows) {
                const chargeRes = await client.query('SELECT * FROM charges WHERE id = $1 FOR UPDATE', [allocation.charge_id]);
                const charge = chargeRes.rows[0];
                if (!charge) {
                    this.logger.warn(`Charge ${allocation.charge_id} no encontrado al borrar voucher ${id}`);
                    continue;
                }

                const allocAmount = parseFloat(allocation.amount || '0');
                amountByUser.set(charge.user_id, roundCents((amountByUser.get(charge.user_id) || 0) + allocAmount));

                // allocation.amount incluye la multa cobrada en ese pago (allocation.fine_amount),
                // igual que paid_amount incluye fine_amount. Antes solo se restaba paid_amount:
                // la multa quedaba "fantasma" en fine_amount, el estado se decidía contra un
                // paid_amount con multa incluida y computeFineBase (amount - (paid - fine))
                // inflaba la base de las multas siguientes. Lo detecta LEDGER_INTEGRITY_SQL
                // (multa_distinta_de_asignada) y lo cubre test/ledger-db.e2e-spec.ts.
                const allocFine = parseFloat(allocation.fine_amount || '0');
                const newPaidAmount = roundCents(Math.max(0, parseFloat(charge.paid_amount || '0') - allocAmount));
                const newFineAmount = roundCents(Math.max(0, parseFloat(charge.fine_amount || '0') - allocFine));
                const newBasePaid = roundCents(newPaidAmount - newFineAmount);

                const deposit = charge as { id: string; type: string; amount: string | null };
                if (deposit.type === 'extra_savings') {
                    // Un depósito de ahorro extra es el cargo y su pago a la vez: borrar el
                    // comprobante retira el depósito (baja el monto del cargo), en vez de dejar
                    // un "ahorro pendiente" que nadie debe (regla ahorro_extra_pendiente).
                    const newAmount = roundCents(Math.max(0, parseFloat(deposit.amount || '0') - (allocAmount - allocFine)));
                    if (newAmount <= 0) {
                        emptiedExtraSavings.push(deposit.id);
                    } else {
                        await client.query(
                            `UPDATE charges SET amount = $1, paid_amount = $2, fine_amount = $3, status = 'paid', updated_at = NOW()
                             WHERE id = $4`,
                            [newAmount.toFixed(2), newPaidAmount.toFixed(2), newFineAmount.toFixed(2), deposit.id],
                        );
                    }
                    continue;
                }

                let newStatus = 'pending';
                if (newPaidAmount > 0) {
                    newStatus = newBasePaid >= parseFloat(charge.amount || '0') ? 'paid' : 'partial';
                }

                // El flag de "sigue pagado" va en su propio parámetro ($5): no se reusa $2
                // (status) dentro de un CASE (ver CLAUDE.md, "inconsistent types deduced").
                await client.query(
                    `UPDATE charges SET
                        paid_amount = $1,
                        fine_amount = $4,
                        status = $2,
                        paid_at = CASE WHEN $5 THEN paid_at ELSE NULL END,
                        voucher_url = CASE WHEN $1::numeric = 0 THEN NULL ELSE voucher_url END,
                        updated_at = NOW()
                    WHERE id = $3`,
                    [newPaidAmount.toFixed(2), newStatus, charge.id, newFineAmount.toFixed(2), newStatus === 'paid']
                );
            }

            // Auditoría dentro de la misma transacción -- una fila por cada miembro
            // afectado, con SU porción del monto revertido (no el total del voucher).
            for (const [userId, amount] of amountByUser) {
                await client.query(
                    `INSERT INTO voucher_deletions (voucher_id, group_id, user_id, amount, reason, deleted_by)
                     VALUES ($1, $2, $3, $4, $5, $6)`,
                    [id, groupId, userId, amount, reason || 'Sin motivo especificado', deletedBy || null],
                );
            }
            if (amountByUser.size === 0) {
                // Voucher sin allocations resolubles (caso raro) -- se audita igual sin usuario.
                await client.query(
                    `INSERT INTO voucher_deletions (voucher_id, group_id, user_id, amount, reason, deleted_by)
                     VALUES ($1, $2, NULL, $3, $4, $5)`,
                    [id, groupId, voucherAmount, reason || 'Sin motivo especificado', deletedBy || null],
                );
            }

            // El comprobante de WhatsApp que originó este voucher (si vino de ahí) no
            // debe volver a aparecer como "detectado" -- whatsapp_receipt_intakes.voucher_id
            // tiene ON DELETE SET NULL, así que sin esto, borrar el voucher deja el
            // intake con voucher_id = NULL y las queries de "pendiente" (voucher_id IS
            // NULL AND dismissed_at IS NULL) lo vuelven a mostrar como si nunca se
            // hubiera resuelto. Se marca descartado con el mismo motivo antes de que la
            // FK lo desvincule.
            await client.query(
                `UPDATE whatsapp_receipt_intakes
                 SET dismissed_at = NOW(), dismissed_by = $1, dismissed_reason = $2
                 WHERE voucher_id = $3 AND dismissed_at IS NULL`,
                [deletedBy || null, reason || 'Comprobante eliminado por el administrador', id],
            );

            // Antes de borrar las allocations (y con ello reabrir los cargos), eliminar
            // los cargos type='fine' que se congelaron cuando esos cargos se pagaron.
            // Si el voucher que se revierte fue el que cerró la base y congeló la multa,
            // la deuda de la base vuelve a estar pendiente -- ya no tiene sentido cobrar
            // la multa congelada en ese momento. source_charge_id enlaza cada fine con
            // el cargo original del que provino.
            const frozenFineIds = await client.query(
                `SELECT fc.id FROM charges fc
                 JOIN voucher_allocations va ON va.charge_id = fc.source_charge_id
                 WHERE va.voucher_id = $1
                   AND fc.type = 'fine'
                   AND fc.status = 'pending'
                   AND fc.source_charge_id IS NOT NULL`,
                [id],
            );
            for (const row of frozenFineIds.rows) {
                await client.query('DELETE FROM charges WHERE id = $1', [row.id]);
            }

            await client.query('DELETE FROM voucher_allocations WHERE voucher_id = $1', [id]);
            await client.query('DELETE FROM vouchers WHERE id = $1', [id]);
            if (emptiedExtraSavings.length) {
                await client.query(`DELETE FROM charges WHERE id = ANY($1::uuid[]) AND type = 'extra_savings'`, [emptiedExtraSavings]);
            }
        }
        return { groupId, amountByUser };
    }

    /** Multa al día de un cargo, para cobrarla junto con su saldo (fondo del cierre). */
    async liveFineForCharge(client: PoolClient, charge: Record<string, unknown>, groupId: string, asOf: Date): Promise<number> {
        const fine = await this.computeLiveFineForCharge(client, charge, groupId, asOf);
        return fine?.outstanding ?? 0;
    }

    /**
     * Borrar el comprobante de un depósito de ahorro extra saca ese dinero de la bolsa extra del
     * socio. Si ya está prestado (la bolsa no tiene libre al menos ese monto), se rechaza: el
     * préstamo quedaría financiado con dinero que ya no existe. Toma el lock de capital del
     * grupo, igual que financiar un préstamo (docs/ahorro-extra.md §3.1).
     */
    private async assertExtraSavingsDepositRemovable(
        client: PoolClient,
        allocations: Array<{ charge_id: string; amount: string; fine_amount: string | null }>,
    ): Promise<void> {
        if (!allocations.length) return;
        const res = await client.query(
            `SELECT id, group_id, user_id FROM charges WHERE id = ANY($1::uuid[]) AND type = 'extra_savings'`,
            [allocations.map((a) => a.charge_id)],
        );
        if (!res.rows.length) return;
        const byUser = new Map<string, { groupId: string; cents: number }>();
        for (const row of res.rows as Array<{ id: string; group_id: string; user_id: string }>) {
            const base = allocations
                .filter((a) => a.charge_id === row.id)
                .reduce((sum, a) => sum + toCents(Number(a.amount || 0)) - toCents(Number(a.fine_amount || 0)), 0);
            const current = byUser.get(row.user_id) ?? { groupId: row.group_id, cents: 0 };
            byUser.set(row.user_id, { groupId: row.group_id, cents: current.cents + base });
        }
        const groupIds = [...new Set([...byUser.values()].map((v) => v.groupId))];
        for (const groupId of groupIds) await this.capital.lockGroup(client, groupId);
        for (const [userId, { groupId, cents }] of byUser) {
            const free = await this.capital.freeExtraCents(client, groupId, userId);
            if (cents > free) {
                throw new ConflictException(
                    `No se puede borrar este depósito de ahorro extra: el socio solo tiene $${fromCents(Math.max(0, free)).toFixed(2)} libres; el resto ya está prestado. Espera a que vuelva de los préstamos.`,
                );
            }
        }
    }

    /**
     * Borrar el comprobante de una cuota de ahorro (cuota o agasajo) cuyo dinero ya se usó dejaría
     * ese uso pagado con un ahorro que ya no existe: una deuda pagada con «Pagar con ahorro» o en
     * Suspensión (traspaso_mayor_que_ahorro), un egreso pagado «Con su ahorro» o un anticipo del
     * pago de gestión. Se rechaza; primero se deshace ese uso. Toma el lock de capital del grupo,
     * el mismo que esos pagos, para que no se crucen.
     */
    private async assertSavingsNotUsed(
        client: PoolClient,
        allocations: Array<{ charge_id: string; amount: string; fine_amount: string | null }>,
    ): Promise<void> {
        if (!allocations.length) return;
        const res = await client.query(
            `SELECT c.id, c.group_id, c.user_id, c.type,
                    EXISTS (SELECT 1 FROM internal_transfers it WHERE it.from_charge_id = c.id) AS transferred
               FROM charges c WHERE c.id = ANY($1::uuid[]) AND c.type IN ('fee', 'agasajo')`,
            [allocations.map((a) => a.charge_id)],
        );
        const rows = res.rows as Array<{ id: string; group_id: string; user_id: string; type: 'fee' | 'agasajo'; transferred: boolean }>;
        if (!rows.length) return;
        for (const groupId of new Set(rows.map((r) => r.group_id))) {
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`capital:${groupId}`]);
        }
        if (rows.some((r) => r.transferred)) {
            throw new ConflictException(
                'El ahorro de esta cuota ya pagó otros valores («Pagar con ahorro» o Suspensión). Deshaz primero ese pago con ahorro y después borra el comprobante.',
            );
        }
        // Lo que este comprobante saca del ahorro de cada socio, por tipo (sin la multa).
        const removed = new Map<string, { groupId: string; userId: string; type: 'fee' | 'agasajo'; cents: number }>();
        for (const row of rows) {
            const cents = allocations
                .filter((a) => a.charge_id === row.id)
                .reduce((sum, a) => sum + toCents(Number(a.amount || 0)) - toCents(Number(a.fine_amount || 0)), 0);
            const key = `${row.group_id}:${row.user_id}:${row.type}`;
            const current = removed.get(key) ?? { groupId: row.group_id, userId: row.user_id, type: row.type, cents: 0 };
            removed.set(key, { ...current, cents: current.cents + cents });
        }
        const usedByGroup = new Map<string, { liquidity: Map<string, number>; advances: Map<string, { fee: number; agasajo: number }> }>();
        for (const item of removed.values()) {
            if (item.cents <= 0) continue;
            let used = usedByGroup.get(item.groupId);
            if (!used) {
                used = { liquidity: await liquiditySavingsUsedByUser(client, item.groupId), advances: await adminFeeAdvancesByUser(client, item.groupId) };
                usedByGroup.set(item.groupId, used);
            }
            const neededCents = toCents(item.type === 'fee' ? used.liquidity.get(item.userId) ?? 0 : 0)
                + toCents(used.advances.get(item.userId)?.[item.type] ?? 0);
            if (neededCents <= 0) continue;
            const savingsRes = await client.query(
                `SELECT COALESCE(SUM(GREATEST(COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)
                        - COALESCE((SELECT SUM(it.amount) FROM internal_transfers it WHERE it.from_charge_id = c.id), 0), 0)), 0)::text AS savings
                   FROM charges c WHERE c.group_id = $1 AND c.user_id = $2 AND c.type = $3`,
                [item.groupId, item.userId, item.type],
            );
            const savingsCents = toCents(Number((savingsRes.rows[0] as { savings: string }).savings));
            if (savingsCents - item.cents < neededCents) {
                throw new ConflictException(
                    `No se puede borrar este comprobante: $${fromCents(neededCents).toFixed(2)} del ahorro de ${item.type === 'fee' ? 'cuota' : 'agasajo'} de este socio ya pagaron egresos o la gestión. Deshaz primero ese pago con ahorro.`,
                );
            }
        }
    }

    /**
     * Un pago que cubría a varias personas (un jefe que pagó por su familia) se anula con UN
     * mensaje por teléfono, con el total y la parte de cada una; antes el jefe recibía uno por
     * persona. Un comprobante viejo sin grupo sigue avisando a cada socio a su teléfono.
     */
    private async notifyVoucherDeletedByPhone(groupId: string | null, amountByUser: Map<string, number>, reason?: string): Promise<void> {
        if (!groupId) {
            for (const [userId, amount] of amountByUser) await this.notifyVoucherDeleted(userId, groupId, amount, reason);
            return;
        }
        const recipients = await loadNoticeRecipients(this.db, groupId, [...amountByUser.keys()]);
        const items = [...amountByUser].flatMap(([userId, amount]) =>
            (recipients.get(userId) ?? []).map((reader) => ({ reader, userId, amount })));
        const groupRes = await this.db.query('SELECT name FROM savings_groups WHERE id = $1', [groupId]);
        const groupName = (groupRes.rows[0] as { name?: string } | undefined)?.name;
        const currentPeriodKey = ecuadorPeriodKey();
        for (const phoneGroup of groupByPhone(items)) {
            const [first] = phoneGroup.items;
            const total = roundCents(phoneGroup.items.reduce((sum, item) => sum + item.amount, 0));
            const text = phoneGroup.items.length === 1
                ? buildVoucherReversalMessage({ ...greetingFields(first.reader), firstName: first.reader.memberFirstName, amount: first.amount, reason, groupName })
                : (() => {
                    // «Tú» solo si una sola de esas personas es dueña del número; si son varias
                    // personas con el mismo celular, se saluda a todas y cada parte va con su nombre.
                    const owners = phoneGroup.items.filter((item) => item.reader.route === 'own' && !item.reader.isSoma);
                    const greet = owners.length > 1 ? joinNames(owners.map((item) => item.reader.memberFirstName)) : phoneGroup.recipientFirstName;
                    return buildVoucherReversalMessage({
                        firstName: greet, recipientName: greet, amount: total, reason, groupName,
                        people: phoneGroup.items.map((item) => ({
                            name: item.reader.memberFirstName, amount: item.amount, own: owners.length === 1 && owners[0] === item,
                        })),
                    });
                })();
            const logIds: string[] = [];
            for (const item of phoneGroup.items) {
                const logRes = await this.db.query(
                    `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, message, status, subtype, period)
                     VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', 'voucher_deleted', $6) RETURNING id`,
                    [groupId, item.userId, item.reader.memberFirstName || null, phoneGroup.phone, text, currentPeriodKey],
                );
                logIds.push((logRes.rows[0] as { id: string }).id);
            }
            await this.notificationQueue.enqueue(phoneGroup.phone, text, async () => {}, { priority: 'high', logIds });
        }
    }

    private async notifyVoucherDeleted(userId: string, groupId: string | null, amount: number, reason?: string): Promise<void> {
        try {
            const userRes = await this.db.query(`SELECT ${greetingNameSql('users')} AS first_name, telefono FROM users WHERE id = $1`, [userId]);
            if (userRes.rows.length === 0) return;
            const { first_name: firstName, telefono: ownPhone } = userRes.rows[0];
            // A quien recibe los avisos del socio (él, su jefe o los dos). Un comprobante viejo
            // sin grupo no tiene a quién más avisar: a su propio teléfono.
            const recipients = await noticeRecipientsFor(this.db, groupId, userId);
            const readers: Array<{ phone: string; greeting: NoticeReader }> = recipients.length
                ? recipients.map((r) => ({ phone: r.phone, greeting: greetingFields(r) }))
                : (!groupId && String(ownPhone || '').trim() ? [{ phone: String(ownPhone).trim(), greeting: {} }] : []);

            const groupRes = groupId ? await this.db.query('SELECT name FROM savings_groups WHERE id = $1', [groupId]) : null;
            const currentPeriodKey = ecuadorPeriodKey();
            for (const { phone, greeting } of readers) {
            const text = buildVoucherReversalMessage({
                ...greeting, firstName, amount, reason, groupName: groupRes?.rows[0]?.name,
            });

            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, message, status, subtype, period)
                 VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', 'voucher_deleted', $6) RETURNING id`,
                [groupId, userId, firstName || null, phone, text, currentPeriodKey],
            );
            const logId = logRes.rows[0].id;

            void this.notificationQueue.enqueue(phone, text, async (success, error) => {
                try {
                    // $1 no se puede reusar en SET status = $1 y en CASE WHEN $1 = 'sent' --
                    // Postgres deduce dos tipos distintos para el mismo parámetro (varchar
                    // de la columna vs. text del literal). El booleano `success` va aparte.
                    await this.db.query(
                        `UPDATE notification_logs
                         SET status = $1, error = $2, sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END
                         WHERE id = $3`,
                        [success ? 'sent' : 'failed', error || null, logId, success],
                    );
                } catch (err) {
                    this.logger.error(`No se pudo actualizar notification_logs ${logId}`, err as Error);
                }
            }, { priority: 'high' , logIds: [logId]});
            }
        } catch (error) {
            this.logger.error(`notifyVoucherDeleted falló para usuario ${userId}`, error as Error);
        }
    }

    // Panel de Suspensión: arma el texto humanizado de cierre de cuenta leyendo el
    // estado real de la BD (member_action_log para lo condonado -- las cuotas
    // eliminadas ya no existen en `charges`, solo quedan en el snapshot -- e
    // internal_transfers + charges para lo que se pagó con el ahorro y lo que
    // sigue pendiente). No depende de encadenar resultados entre las acciones
    // individuales del panel: siempre refleja el estado final sin importar cuántas
    // veces se deshizo/rehizo cada acción.
    // Panel de Suspensión: arma el texto humanizado de cierre de cuenta leyendo el
    // estado real de la BD (member_action_log para lo condonado, internal_transfers +
    // charges para lo pagado con ahorro y lo pendiente) y delega el armado del texto a
    // buildClosureReportMessage (puro, ver closure-report.ts).
    private async buildClosureReportText(groupId: string, userId: string): Promise<{ messages: Array<{ text: string; phone: string }>; firstName: string } | null> {
        const userRes = await this.db.query(
            `SELECT ${greetingNameSql('u')} AS "firstName", g.name AS "groupName"
             FROM users u, savings_groups g
             WHERE u.id = $1 AND g.id = $2`,
            [userId, groupId]
        );
        // A quien recibe los avisos del socio (él, su jefe o los dos).
        const recipients = await noticeRecipientsFor(this.db, groupId, userId);
        if (userRes.rows.length === 0 || !recipients.length) return null;
        const { firstName, groupName } = userRes.rows[0];

        // Lo condonado: solo existe en el snapshot de member_action_log (las cuotas
        // eliminadas por delete_pending_fees ya no están en `charges`).
        const actionsRes = await this.db.query(
            `SELECT action_type, snapshot FROM member_action_log
             WHERE group_id = $1 AND user_id = $2 AND undone_at IS NULL
             ORDER BY performed_at ASC`,
            [groupId, userId]
        );
        let deletedFeesCount = 0;
        let deletedFeesTotal = 0;
        let waivedInterestTotal = 0;
        let consolidated = false;
        for (const row of actionsRes.rows) {
            const snap = row.snapshot || {};
            if (row.action_type === 'delete_pending_fees' && Array.isArray(snap.charges)) {
                deletedFeesCount += snap.charges.length;
                deletedFeesTotal = roundCents(deletedFeesTotal + snap.charges.reduce((s: number, c: any) => s + parseFloat(c.amount), 0));
            } else if (row.action_type === 'waive_interest' && Array.isArray(snap.charges)) {
                waivedInterestTotal = roundCents(waivedInterestTotal + snap.charges.reduce((s: number, c: any) => s + (parseFloat(c.amountBefore) - parseFloat(c.amountAfter)), 0));
            } else if (row.action_type === 'consolidate_loan_capital') {
                consolidated = true;
            }
        }

        // Lo que su ahorro pagó realmente (internal_transfers hacia cada cuota).
        const paidRes = await this.db.query(
            `SELECT c.type, c.notes, c.period, c.due_date AS "dueDate", c.amount, c.fine_amount AS "fineAmount", c.status,
                    COALESCE(SUM(it.amount), 0) AS "savingsApplied"
             FROM charges c
             JOIN internal_transfers it ON it.to_charge_id = c.id
             WHERE it.to_user_id = $1 AND c.group_id = $2
             GROUP BY c.id, c.type, c.notes, c.period, c.due_date, c.amount, c.fine_amount, c.status
             ORDER BY c.type, c.due_date`,
            [userId, groupId]
        );

        // Ahorro propio total (puede haber cubierto deuda de un familiar vinculado).
        const ownSavingsRes = await this.db.query(
            `SELECT COALESCE(SUM(amount), 0) AS total FROM internal_transfers WHERE from_user_id = $1`,
            [userId]
        );

        // Lo que sigue pendiente: solo capital de préstamo.
        const pendingRes = await this.db.query(
            `SELECT id, notes, period, amount, paid_amount AS "paidAmount", due_date AS "dueDate"
             FROM charges
             WHERE user_id = $1 AND group_id = $2 AND type = 'loan_capital' AND status IN ('pending', 'partial')
             ORDER BY due_date`,
            [userId, groupId]
        );

        const messages = recipients.map((reader) => ({
            phone: reader.phone,
            text: buildClosureReportMessage({
                ...greetingFields(reader), groupName,
                ahorroPropio: ownSavingsRes.rows[0].total,
                deletedFeesCount, deletedFeesTotal, waivedInterestTotal, consolidated,
                paid: paidRes.rows,
                pending: pendingRes.rows,
            }),
        }));

        return { messages, firstName: firstName?.trim() || 'Usuario' };
    }

    // Se dispara al suspender un miembro (GroupsService.setMemberSuspension) --
    // fire-and-forget desde ahí, nunca debe bloquear ni hacer fallar la suspensión.
    async sendClosureReport(groupId: string, userId: string): Promise<{ success: boolean; reason?: string }> {
        try {
            const built = await this.buildClosureReportText(groupId, userId);
            if (!built) return { success: false, reason: 'no_phone' };
            const { messages, firstName } = built;
            for (const { text, phone } of messages) {
            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, message, status, subtype)
                 VALUES ($1, $2, $3, $4, 'custom', $5, 'queued', 'closure_report') RETURNING id`,
                [groupId, userId, firstName, phone, text],
            );
            const logId = logRes.rows[0].id;

            void this.notificationQueue.enqueue(phone, text, async (success, error) => {
                try {
                    await this.db.query(
                        `UPDATE notification_logs
                         SET status = $1, error = $2, sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END
                         WHERE id = $3`,
                        [success ? 'sent' : 'failed', error || null, logId, success],
                    );
                } catch (err) {
                    this.logger.error(`No se pudo actualizar notification_logs ${logId}`, err as Error);
                }
            }, { priority: 'high' , logIds: [logId]});
            }

            return { success: true };
        } catch (error) {
            this.logger.error(`sendClosureReport falló para usuario ${userId} en grupo ${groupId}`, error as Error);
            return { success: false, reason: 'error' };
        }
    }

    async revertVoucherByChargeId(chargeId: string) {
        const allocRes = await this.db.query(
            'SELECT id, voucher_id FROM voucher_allocations WHERE charge_id = $1 ORDER BY id DESC LIMIT 1',
            [chargeId]
        );

        if (allocRes.rows.length > 0) {
            const voucherId = allocRes.rows[0].voucher_id;
            return await this.deleteVoucherById(voucherId);
        }

        const chargeRes = await this.db.query('SELECT voucher_url FROM charges WHERE id = $1', [chargeId]);
        if (chargeRes.rows.length === 0) return { error: 'Charge not found' };

        const voucherUrl = chargeRes.rows[0].voucher_url;

        if (voucherUrl === 'processed-metadata-only') {
            const query = `
                UPDATE charges 
                SET status = 'pending', 
                    paid_at = NULL, 
                    paid_amount = NULL, 
                    fine_amount = 0, 
                    voucher_url = NULL,
                    notes = NULL
                WHERE id = $1
                RETURNING *;
            `;
            const result = await this.db.query(query, [chargeId]);
            return { reverted: result.rowCount, charges: result.rows };
        }

        if (voucherUrl) {
            const query = `
                UPDATE charges 
                SET status = 'pending', 
                    paid_at = NULL, 
                    paid_amount = NULL, 
                    fine_amount = 0, 
                    voucher_url = NULL,
                    notes = NULL
                WHERE voucher_url = $1
                RETURNING *;
            `;
            const result = await this.db.query(query, [voucherUrl]);
            return { reverted: result.rowCount, charges: result.rows };
        } else {
            const query = `
                UPDATE charges 
                SET status = 'pending', 
                    paid_at = NULL, 
                    paid_amount = NULL, 
                    fine_amount = 0, 
                    voucher_url = NULL,
                    notes = NULL
                WHERE id = $1
                RETURNING *;
            `;
            const result = await this.db.query(query, [chargeId]);
            return { reverted: result.rowCount, charges: result.rows };
        }
    }

    async processBatchPayment(dto: BatchPaymentInput) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const { voucherId, count } = await this.applyVoucherWithClient(client, dto);
            await client.query('COMMIT');

            if (dto.intakeId) {
                // Fire-and-forget: un problema notificando al miembro (número inválido,
                // cola llena, etc.) nunca debe hacer fallar la respuesta del pago, que ya
                // se aplicó y confirmó exitosamente -- notifyReceiptStatus atrapa sus
                // propios errores, este .catch es una defensa adicional.
                this.notifyReceiptStatus(dto.intakeId, dto.groupId || '', voucherId).catch((err) => {
                    this.logger.error('Fallo al notificar estado de comprobante', err);
                });
            } else if (dto.notifyMember) {
                // Pago a mano: lo manda el outbox ya guardado, sin esperar al próximo minuto.
                void this.dispatchReceiptNotifications();
            }

            return { success: true, voucherId, count };

        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Batch payment processing failed:', error);
            if (error?.code === '23505' && String(error?.message).includes('referencia bancaria')) {
                throw new ConflictException('Esta referencia bancaria ya está registrada.');
            }
            throw error;
        } finally {
            client.release();
        }
    }

    // Cuerpo real de la aplicación de un pago (todo lo que antes vivía directo entre
    // BEGIN/COMMIT de processBatchPayment), extraído para que un llamador que ya abrió
    // su propia transacción (ej. AutoApplyService, que necesita tomar un advisory lock
    // ANTES de leer/decidir la asignación) pueda reusar exactamente la misma lógica sin
    // abrir un segundo client ni duplicar código. `client` participa en la transacción
    // que ya haya abierto quien llama -- este método nunca hace BEGIN/COMMIT/ROLLBACK.
    // Público (no private) -- AutoApplyService (Fase 8B) necesita llamarlo desde su
    // propia transacción, ya abierta con un advisory lock tomado antes de decidir la
    // asignación (ver Fase 8A). Nunca hace BEGIN/COMMIT/ROLLBACK, eso es
    // responsabilidad exclusiva de quien abrió `client`.
    async applyVoucherWithClient(client: PoolClient, dto: BatchPaymentInput): Promise<{ voucherId: string; count: number }> {
        const voucherDate = dto.paidAt ? new Date(dto.paidAt) : new Date();

        if (!Array.isArray(dto.charges) || dto.charges.length === 0) {
            throw new BadRequestException('Debes seleccionar al menos un cargo para registrar el pago.');
        }
        if (new Set(dto.charges.map((charge) => charge.id)).size !== dto.charges.length) {
            throw new BadRequestException('Un mismo cargo no puede aparecer más de una vez en el pago.');
        }
        // Un pago pertenece a un solo grupo. Sin groupId se saltaban la validación de grupo
        // y la de la multa (cualquier "fine" ≤ monto pasaba) y el voucher quedaba sin grupo;
        // la interfaz siempre lo envía, pero el backend no debe depender de eso.
        const groupsRes = await client.query(
            'SELECT DISTINCT group_id FROM charges WHERE id = ANY($1::uuid[])',
            [dto.charges.map((charge) => charge.id)],
        );
        const chargeGroups = (groupsRes.rows as Array<{ group_id: string }>).map((row) => row.group_id);
        if (chargeGroups.length > 1) {
            throw new BadRequestException('Un pago no puede incluir cargos de grupos distintos.');
        }
        if (!dto.groupId && chargeGroups.length === 1) dto = { ...dto, groupId: chargeGroups[0] };

        const fineAssessments: Record<string, Record<string, unknown>> = {};
        for (const item of dto.charges) {
            const amount = Number(item.amount);
            const fine = Number(item.fine || 0);
            if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(fine) || fine < 0 || fine > amount) {
                throw new BadRequestException('El pago contiene montos o multas inválidos.');
            }
        }

        // Solo cuando el pago viene de un comprobante de WhatsApp ya detectado por
        // el sistema automático (Revisar Pagos -> "comprobante detectado") se
        // clasifica distinto y se guarda la imagen ya recibida. En cualquier otro
        // caso -- el 100% de los pagos manuales, igual que siempre -- quedan
        // exactamente los mismos valores que ya se usaban (sin imagen, manual/
        // admin_manual), no cambia nada del comportamiento existente.
        let imageUrl: string | null = null;
        let source = 'admin_manual';
        let status = 'manual';
        if (dto.intakeId) {
            const intakeRes = await client.query(
                'SELECT image_path FROM whatsapp_receipt_intakes WHERE id = $1',
                [dto.intakeId],
            );
            if (intakeRes.rows.length > 0) {
                imageUrl = intakeRes.rows[0].image_path;
                source = dto.autoApplied ? 'auto_applied' : 'whatsapp_auto';
                status = dto.autoApplied ? 'auto_applied' : 'auto_matched';
            }
        }

        // Comprobante único: el mismo N° de comprobante (del mismo banco, para no
        // confundir números de referencia que coincidan por casualidad entre bancos
        // distintos) no puede aplicarse dos veces -- es la defensa real contra
        // reenviar un comprobante ya usado para que quede "pagado" más de una vez.
        // Nunca corre para pagos manuales sin N° de comprobante (comportamiento sin
        // cambios), y no valida nada contra el historial: solo compara un voucher
        // NUEVO contra los que ya existen, así que vouchers viejos sin este dato no
        // generan ningún falso conflicto.
        if (dto.transactionId) {
            const dupRes = await client.query(
                `SELECT id, amount, date FROM vouchers
                 WHERE btrim(transaction_id) = btrim($1) AND lower(btrim(COALESCE(bank_name, ''))) = lower(btrim(COALESCE($2, '')))
                 LIMIT 1`,
                [dto.transactionId, dto.bankName || null],
            );
            if (dupRes.rows.length > 0) {
                const existing = dupRes.rows[0];
                const existingDate = new Date(existing.date).toLocaleDateString('es-EC');
                throw new ConflictException(
                    `Este comprobante (N° ${dto.transactionId}${dto.bankName ? `, ${dto.bankName}` : ''}) ya fue registrado el ${existingDate} por $${Number(existing.amount).toFixed(2)}.`,
                );
            }
        }

        // Un pago de capital de un socio suspendido puede estar aplicado al cargo
        // histórico más antiguo (para conservar el saldo y la auditoría correctos),
        // pero se debe presentar como regularización del mes en que se recibió. Se
        // guarda ese metadato en el voucher, sin alterar periodos ni cargos.
        const suspendedCapitalRes = await client.query(
            `SELECT c.id
             FROM charges c
             JOIN group_members gm ON gm.group_id = c.group_id AND gm.user_id = c.user_id
             WHERE c.id = ANY($1::uuid[]) AND c.type = 'loan_capital' AND gm.status = 'suspended'`,
            [dto.charges.map(charge => charge.id)],
        );
        let voucherNotes = dto.notes;
        if (suspendedCapitalRes.rows.length > 0) {
            let metadata: Record<string, unknown> = {};
            try {
                const parsed = JSON.parse(dto.notes || '{}');
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) metadata = parsed;
            } catch {
                metadata = { originalNote: dto.notes };
            }
            const existingIds = Array.isArray(metadata.regularizationChargeIds)
                ? metadata.regularizationChargeIds.filter((id): id is string => typeof id === 'string')
                : [];
            voucherNotes = JSON.stringify({
                ...metadata,
                regularizationPeriod: typeof metadata.regularizationPeriod === 'string'
                    ? metadata.regularizationPeriod
                    : ecuadorPeriodKey(voucherDate),
                regularizationChargeIds: [...new Set([...existingIds, ...suspendedCapitalRes.rows.map(row => row.id)])],
            });
        }

        const vRes = await client.query(
            `INSERT INTO vouchers (
                url, amount, notes, date,
                transaction_id, origin_name, origin_account,
                destination_name, destination_account, bank_name, raw_text,
                group_id, image_url, source, status, receipt_date,
                created_at
            )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
             RETURNING id`,
            [
                null, // dto.voucherUrl || '' --> Stop storing voucher images
                dto.charges.reduce((sum, c) => sum + Number(c.amount), 0),
                voucherNotes,
                voucherDate,
                dto.transactionId || null,
                dto.originName || null,
                dto.originAccount || null,
                dto.destinationName || null,
                dto.destinationAccount || null,
                dto.bankName || null,
                null, // dto.rawText || null --> Stop storing OCR raw text
                dto.groupId || null,
                imageUrl,
                source,
                status,
                dto.receiptDate || null,
            ]
        );
        const voucherId = vRes.rows[0].id;
        // Outbox en la misma transacción: el aviso se manda después del COMMIT y, si falla,
        // se reintenta. Un pago a mano no tiene intake (intake_id NULL).
        if (dto.groupId && (dto.intakeId || dto.notifyMember)) await client.query(
            `INSERT INTO receipt_notification_outbox(voucher_id,intake_id,group_id) VALUES ($1,$2,$3)`,
            [voucherId,dto.intakeId || null,dto.groupId]);


        for (const item of dto.charges) {
            // FOR UPDATE: bloquea la fila para que dos pagos en lote concurrentes
            // sobre el mismo charge no se pisen al sumar paid_amount.
            // Se traen todos los campos necesarios para el cálculo de multa.
            const chargeRes = await client.query(
                `SELECT rules_config, interest_waived, group_id, amount, paid_amount, fine_amount, type, loan_id, due_date, period, user_id
                 FROM charges WHERE id = $1 FOR UPDATE`,
                [item.id],
            );
            if (chargeRes.rows.length === 0) {
                throw new NotFoundException(`No se encontró el cargo ${item.id}.`);
            }

            const charge = chargeRes.rows[0];
            if (dto.groupId && charge.group_id !== dto.groupId) {
                throw new BadRequestException('El cargo seleccionado no pertenece a este grupo.');
            }
            const totalToPay = Number(charge.amount);
            const previouslyPaid = Number(charge.paid_amount || 0);
            const paymentAmount = Number(item.amount);
            const previouslyPaidFine = Number(charge.fine_amount || 0);
            const paymentFine = Number(item.fine || 0);
            const previousBasePaid = roundCents(Math.max(0, previouslyPaid - previouslyPaidFine));
            const pendingBase = roundCents(Math.max(0, totalToPay - previousBasePaid));
            const basePayment = roundCents(paymentAmount - paymentFine);
            const fineAssessment = dto.groupId
                ? await this.computeLiveFineForCharge(client, charge, dto.groupId, voucherDate)
                : null;
            const liveFineBeforePayment = fineAssessment?.outstanding || 0;

            if (basePayment > pendingBase + 0.001) {
                throw new BadRequestException(
                    `El abono al cargo ${item.id} supera su saldo pendiente de $${pendingBase.toFixed(2)}.`,
                );
            }
            if (paymentFine > liveFineBeforePayment + 0.001) {
                throw new BadRequestException(
                    `La multa aplicada al cargo ${item.id} supera el valor pendiente de $${liveFineBeforePayment.toFixed(2)}.`,
                );
            }

            const finalPaidAmount = roundCents(previouslyPaid + paymentAmount);
            const finalFineAmount = roundCents(previouslyPaidFine + paymentFine);
            const finalBasePaid = roundCents(finalPaidAmount - finalFineAmount);

            const baseWasPaid = previousBasePaid < totalToPay;
            let newStatus = 'partial';
            if (finalBasePaid >= totalToPay) {
                newStatus = 'paid';
            }

            await client.query(
                'INSERT INTO voucher_allocations (voucher_id, charge_id, amount, fine_amount) VALUES ($1, $2, $3, $4)',
                [voucherId, item.id, paymentAmount, paymentFine]
            );

            let updateQuery = `
                UPDATE charges
                SET status = $1,
                    paid_amount = $2,
                    fine_amount = $3,
                    updated_at = NOW()
            `;
            const params: any[] = [newStatus, finalPaidAmount, finalFineAmount];

            if (newStatus === 'paid') {
                updateQuery += `, paid_at = $${params.length + 1}`;
                params.push(voucherDate);
            }

            updateQuery += ` WHERE id = $${params.length + 1}`;
            params.push(item.id);

            await client.query(updateQuery, params);

            // Cuando este pago cierra la BASE del cargo por primera vez (pasa de partial/
            // pending a paid) y la multa ya estaba corriendo, se congela el monto de multa
            // acumulado hasta este instante como un cargo independiente (type='fine').
            // Esto detiene la acumulación sin perdonar la deuda: la multa queda pendiente
            // y se sigue notificando hasta que el socio la pague por separado.
            if (newStatus === 'paid' && baseWasPaid && dto.groupId) {
                const outstandingFine = roundCents(Math.max(0, liveFineBeforePayment - paymentFine));
                if (outstandingFine > 0) {
                    await this.freezeFineCharge(
                        client, charge, dto.groupId, item.id, outstandingFine, voucherDate,
                    );
                }
                if (fineAssessment && (paymentFine > 0 || outstandingFine > 0)) {
                    fineAssessments[item.id] = { ...fineAssessment, paidNow: paymentFine, frozenNow: outstandingFine };
                }
            } else if (fineAssessment && paymentFine > 0) {
                fineAssessments[item.id] = { ...fineAssessment, paidNow: paymentFine, frozenNow: 0 };
            }
        }

        // Persistir la operación exacta utilizada en este pago, sin alterar cargos,
        // asignaciones ni importes. notes ya admite metadatos JSON de regularización.
        if (Object.keys(fineAssessments).length > 0) {
            let metadata: Record<string, unknown> = {};
            try {
                const parsed = JSON.parse(voucherNotes || '{}');
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) metadata = parsed;
                else if (voucherNotes) metadata = { originalNote: voucherNotes };
            } catch {
                if (voucherNotes) metadata = { originalNote: voucherNotes };
            }
            await client.query('UPDATE vouchers SET notes = $1 WHERE id = $2', [JSON.stringify({ ...metadata, fineAssessments }), voucherId]);
        }

        if (dto.intakeId) {
            // Marca el comprobante como resuelto -- deja de aparecer como
            // pendiente en el roster de "Revisar Pagos" la próxima vez.
            await client.query(
                'UPDATE whatsapp_receipt_intakes SET voucher_id = $1 WHERE id = $2',
                [voucherId, dto.intakeId],
            );
        }

        if (dto.transactionId) {
            // Otras copias del mismo comprobante (la foto enviada dos veces crea dos
            // intakes) quedan descartadas como duplicadas, igual que en auto-apply: si
            // no, la alerta de comprobantes sin resolver las sigue contando. Mismo
            // criterio de duplicado que el chequeo de arriba (N° + banco).
            await client.query(
                `UPDATE whatsapp_receipt_intakes i
                 SET dismissed_at = NOW(), dismissed_by = 'auto', dismissed_reason = $3
                 FROM shadow_voucher_decisions d
                 WHERE d.intake_id = i.id AND i.voucher_id IS NULL AND i.dismissed_at IS NULL
                   AND btrim(d.parsed_transaction_id) = btrim($1)
                   AND lower(btrim(COALESCE(d.parsed_bank_name, ''))) = lower(btrim(COALESCE($2, '')))`,
                [dto.transactionId, dto.bankName || null,
                    `Comprobante duplicado: la transacción ya fue aplicada en el voucher ${voucherId}`],
            );
        }

        return { voucherId, count: dto.charges.length };
    }


    // Avisa por WhatsApp a cada miembro cuyo cargo quedó cubierto por este voucher --
    // completo (sin nada más pendiente este período) o parcial (con saldo restante).
    // Normalmente es un único miembro (el remitente), pero un comprobante puede cubrir
    // cargos de más de uno (ej. cabeza de familia que paga también la cuota de un
    // dependiente a su cargo en el mismo mensaje, ver AllocationService.
    // buildAllocationForCandidates) -- por eso se agrupa por el dueño REAL de cada
    // cargo (voucher_allocations -> charges.user_id) en vez de asumir que todo el
    // monto es "el pago" del remitente del intake. Se invoca después del COMMIT;
    // los errores los recupera el outbox sin revertir el registro financiero.
    // Público -- AutoApplyService (Fase 8B) lo reusa tal
    // cual tras aplicar un pago automático, mismo mensaje que un pago manual.
    //
    // Sin intake (`intakeId` null) es un pago que el admin registró a mano con "Avisar al
    // socio": no hay remitente, así que avisa a cada dueño de los cargos según su
    // notification_mode. A un socio SUSPENDIDO se le dice todo lo que le falta (no solo hasta
    // este mes), porque su deuda ya no tiene calendario de cuotas.
    /**
     * Lo próximo que vence después del mes actual para estas personas: la fecha más cercana
     * (día de Ecuador) y lo que falta de todo lo que vence ese día, sin multa. `null` si ya no
     * tienen nada por pagar en el grupo.
     */
    async nextDueAfter(groupId: string, userIds: string[], currentPeriodKey: string): Promise<{ amount: number; dueDate: Date } | null> {
        const res = await this.db.query(
            `SELECT c.due_date, GREATEST(c.amount - (COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)), 0) AS pending
               FROM charges c
              WHERE c.group_id = $1 AND c.user_id = ANY($2::uuid[]) AND c.status IN ('pending', 'partial')
                AND c.period > $3 AND c.due_date IS NOT NULL`,
            [groupId, userIds, currentPeriodKey]);
        return nextDueFrom((res.rows as Array<{ due_date: Date; pending: string | number }>)
            .map((row) => ({ dueDate: new Date(row.due_date), pending: Number(row.pending) })));
    }

    async notifyReceiptStatus(intakeId: string | null, groupId: string, voucherId: string): Promise<void> {
        try {
            let senderId: string | null = null;
            let senderPhone: string | null = null;
            let senderFirstName = 'socio';
            let groupName = '';
            if (intakeId) {
                const identityRes = await this.db.query(
                    `SELECT d.matched_user_id AS user_id, i.phone,
                            -- Si el comprobante lo mandó el responsable de SOMA, se le saluda a él.
                            CASE WHEN u.is_soma THEN COALESCE(${greetingNameSql('head')}, u.first_name) ELSE ${greetingNameSql('u')} END AS first_name,
                            g.name AS group_name
                     FROM whatsapp_receipt_intakes i
                     LEFT JOIN shadow_voucher_decisions d ON d.intake_id = i.id
                     LEFT JOIN users u ON u.id = d.matched_user_id
                     JOIN savings_groups g ON g.id = $2
                     LEFT JOIN group_members sgm ON sgm.group_id = g.id AND sgm.user_id = u.id
                     LEFT JOIN users head ON head.id = sgm.family_head_id
                     WHERE i.id = $1`,
                    [intakeId, groupId],
                );
                if (identityRes.rows.length === 0) throw new Error('Identidad de comprobante pendiente');
                ({ user_id: senderId, phone: senderPhone, first_name: senderFirstName, group_name: groupName } = identityRes.rows[0]);
                if (!senderId || !senderPhone) throw new Error('Destinatario de confirmación pendiente'); // sin identidad clara, no hay a quién avisar
            } else {
                const groupRes = await this.db.query('SELECT name FROM savings_groups WHERE id = $1', [groupId]);
                groupName = String((groupRes.rows[0] as { name?: string } | undefined)?.name || '');
            }

            const perUserRes = await this.db.query(
                `SELECT c.user_id,
                        SUM(va.amount) AS amount,
                        SUM(CASE WHEN c.type = 'fine' THEN va.amount ELSE COALESCE(va.fine_amount, 0) END) AS fine_total,
                        SUM(CASE WHEN c.type = 'extra_savings' THEN va.amount ELSE 0 END) AS extra_total
                 FROM voucher_allocations va
                 JOIN charges c ON c.id = va.charge_id
                 WHERE va.voucher_id = $1
                 GROUP BY c.user_id`,
                [voucherId],
            );
            if (perUserRes.rows.length === 0) throw new Error('Comprobante sin asignaciones para confirmar');

            const currentPeriodKey = ecuadorPeriodKey();

            const members = await this.db.query(`SELECT gm.user_id,gm.family_head_id,gm.notification_mode,gm.status,${greetingNameSql('u')} AS first_name,u.second_name,u.telefono
                FROM group_members gm JOIN users u ON u.id=gm.user_id WHERE gm.group_id=$1`, [groupId]);
            const memberById = new Map(members.rows.map(row => [row.user_id,row]));
            // El responsable de SOMA puede no ser socio del grupo: se carga aparte para avisarle.
            const outsideHeads=[...new Set((members.rows as Array<{ family_head_id: string | null }>).map(row=>row.family_head_id).filter((id): id is string=>!!id&&!memberById.has(id)))];
            const outsideHeadById=new Map<string,{ user_id:string; first_name:string; telefono:string|null }>();
            if (outsideHeads.length>0) {
                const heads=await this.db.query(`SELECT id AS user_id, ${greetingNameSql('users')} AS first_name, telefono FROM users WHERE id = ANY($1::uuid[])`,[outsideHeads]);
                for (const head of heads.rows as Array<{ user_id:string; first_name:string; telefono:string|null }>) outsideHeadById.set(head.user_id,head);
            }
            const recipients = new Map<string,{ userId:string; firstName:string; phone:string; contributions:Map<string,any> }>();
            const add = (userId:string,phone:string|undefined,firstName:string,contribution:any) => {
                if (!phone) return;
                // Collapse national/international representations of one physical phone.
                const normalized=phone.replace(/\D/g,'').replace(/^0(?=9)/,'593');
                let recipient=recipients.get(normalized);
                if (!recipient) { recipient={userId,firstName,phone,contributions:new Map()}; recipients.set(normalized,recipient); }
                recipient.contributions.set(contribution.user_id,contribution);
            };
            for (const row of perUserRes.rows) {
                const member=memberById.get(row.user_id);
                const mode=member?.notification_mode||'own';
                if (senderId && row.user_id===senderId) add(senderId,senderPhone!,senderFirstName,row);
                else {
                    if (mode==='own'||mode==='both') add(row.user_id,member?.telefono,member?.first_name||'Socio',row);
                    const headId=(member as { family_head_id?: string | null } | undefined)?.family_head_id;
                    const head=headId ? (memberById.get(headId) ?? outsideHeadById.get(headId)) : undefined;
                    if ((mode==='head_only'||mode==='both') && head) add(head.user_id,head.telefono,head.first_name,row);
                }
                // The person who supplied the receipt always gets one complete acknowledgment.
                if (senderId) add(senderId,senderPhone!,senderFirstName,row);
            }
            if (recipients.size === 0) {
                // Pago a mano de socios sin teléfono: no hay a quién avisar, no es un error.
                if (!intakeId) return;
                throw new Error('Destinatario de confirmación pendiente');
            }
            const voucher = await this.db.query('SELECT transaction_id,receipt_date FROM vouchers WHERE id=$1',[voucherId]);
            for (const recipient of recipients.values()) {
                const contributions=[...recipient.contributions.values()];
                const paidAmount=roundCents(contributions.reduce((sum,row)=>sum+Number(row.amount),0));
                // Un suspendido ya no tiene calendario: se le dice TODO lo que le falta.
                const suspended=(contributions as Array<{ user_id: string }>).every(row=>(memberById.get(row.user_id) as { status?: string } | undefined)?.status==='suspended');
                // Saldo hasta el mes actual (todo el saldo si está suspendido): base sin pagar
                // + multa que sigue corriendo en los cargos vencidos (antes solo la base, así
                // que el socio leía un saldo menor al que realmente debía).
                const pending = await this.db.query(`SELECT * FROM charges WHERE group_id=$1 AND user_id=ANY($2::uuid[])
                    AND status IN ('pending','partial') AND ($4::boolean OR period<=$3)`,
                    [groupId,contributions.map(row=>row.user_id),currentPeriodKey,suspended]);
                let pendingBase=0, pendingFine=0;
                for (const charge of pending.rows as Array<{ amount: string; paid_amount: string | null; fine_amount: string | null }>) {
                    pendingBase=roundCents(pendingBase+Number(charge.amount)-(Number(charge.paid_amount||0)-Number(charge.fine_amount||0)));
                    const live=await this.computeLiveFineForCharge(this.db as unknown as PoolClient, charge, groupId, new Date());
                    if (live) pendingFine=roundCents(pendingFine+live.outstanding);
                }
                const pendingAmount=roundCents(pendingBase+pendingFine);
                // Quien quedó al día lee su próximo vencimiento real, o que ya no le queda nada
                // (antes decía siempre «las cuotas de los próximos meses se cobran en su fecha»,
                // también en diciembre sin nada por delante).
                const nextDue = suspended ? undefined : await this.nextDueAfter(groupId, contributions.map((row: { user_id: string }) => row.user_id), currentPeriodKey);
                const text=buildReceiptConfirmationMessage({
                    firstName: recipient.firstName?.trim() || 'socio',
                    groupName: String(groupName || ''),
                    reference: (voucher.rows[0] as { transaction_id?: string | null } | undefined)?.transaction_id || null,
                    amount: paidAmount,
                    fineAmount: roundCents(contributions.reduce((sum,row)=>sum+Number(row.fine_total||0),0)),
                    // Nombre en orden natural ("Ana Palma"), no "Palma - Ana".
                    people: contributions.map(row=>{
                        const member=memberById.get(row.user_id);
                        return { name: member ? `${member.first_name||''} ${member.second_name||''}` : 'Socio', amount: roundCents(Number(row.amount)) };
                    }),
                    pendingAmount,
                    pendingFineAmount: pendingFine,
                    extraSavingsAmount: roundCents((contributions as Array<{ extra_total?: string | null }>).reduce((sum, row) => sum + Number(row.extra_total || 0), 0)),
                    suspendedMonthsLeft: suspended ? suspendedMonthsLeft(currentPeriodKey) : undefined,
                    nextDue,
                });
                const log = await this.db.query(`INSERT INTO notification_logs(group_id,user_id,member_name,phone,category,message,status,subtype,period,receipt_key)
                    VALUES ($1,$2,$3,$4,'receipt_status',$5,'queued',$6,$7,$8)
                    ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO UPDATE SET receipt_key=EXCLUDED.receipt_key RETURNING id`,
                    [groupId,recipient.userId,recipient.firstName,recipient.phone,text,pendingAmount>0?'receipt_registered_partial':'receipt_registered_full',
                    currentPeriodKey,`voucher:${voucherId}:${recipient.phone.replace(/\D/g,'').replace(/^0(?=9)/,'593')}`]);
                const saved=await this.notificationQueue.enqueue(recipient.phone,text,async()=>{}, { priority:'high',delaySeconds:5,logIds:[log.rows[0].id] });
                if (saved===false) throw new Error('No se pudo persistir la confirmación de pago');
            }

            if (intakeId) await this.db.query('UPDATE whatsapp_receipt_intakes SET notified_at = NOW() WHERE id = $1', [intakeId]);
        } catch (error) {
            this.logger.error(`notifyReceiptStatus falló para intake ${intakeId}`, error as Error);
            throw error;
        }
    }

    // Calcula la multa viva de un cargo en un instante dado, usando la configuración real
    // del grupo. Devuelve 0 si el cargo no está vencido, no tiene multa configurada, o ya
    // se cobró toda la multa en este mismo pago (item.fine cubre todo).
    // `asOf` es el instante del pago -- importante para congelar el valor exacto de ese
    // momento, no el del servidor cuando se ejecuta la lógica.
    private async computeLiveFineForCharge(
        client: PoolClient, charge: any, groupId: string, asOf: Date,
    ): Promise<{ base: number; days: number; fineType: string; rule: Record<string, unknown>; calculatedTotal: number; alreadyPaid: number; outstanding: number; sourceType: string; sourceAmount: number; sourceDueDate: string; sourcePeriod: string | null; asOf: string; frozenPeriod: string } | null> {
        const chargeLike = { type: charge.type, status: 'partial', due_date: charge.due_date,interest_waived:charge.interest_waived };
        if (!checkOverdue(chargeLike, asOf)) return null;

        const groupRes = await client.query(
            'SELECT modules_config FROM savings_groups WHERE id = $1',
            [groupId],
        );
        const groupConfig = groupRes.rows[0]?.modules_config || {};
        const fineConfig = getFineConfig(charge.type, charge.rules_config ?? groupConfig);
        if ((fineConfig.fineType || 'none') === 'none') return null;

        let loan: { amount: number | string; interest_rate: number | string } | null = null;
        if (charge.type === 'loan_payment' && charge.loan_id) {
            const loanRes = await client.query(
                'SELECT amount, interest_rate FROM loans WHERE id = $1',
                [charge.loan_id],
            );
            loan = loanRes.rows[0] || null;
        }

        const base = computeFineBase(
            { type: charge.type, amount: charge.amount, paid_amount: charge.paid_amount, fine_amount: charge.fine_amount },
            loan,
        );
        const days = calculateDaysOverdue(new Date(charge.due_date), asOf);
        const liveFine = calculateFineFromDays(base, days, fineConfig);
        const alreadyPaidFine = roundCents(Number(charge.fine_amount || 0));
        return {
            base: roundCents(base), days, fineType: fineConfig.fineType || 'none',
            rule: { ...fineConfig }, calculatedTotal: roundCents(liveFine), alreadyPaid: alreadyPaidFine,
            outstanding: roundCents(Math.max(0, liveFine - alreadyPaidFine)),
            sourceType: charge.type, sourceAmount: Number(charge.amount),
            sourceDueDate: new Date(charge.due_date).toISOString(), sourcePeriod: charge.period || null,
            asOf: asOf.toISOString(), frozenPeriod: ecuadorPeriodKey(asOf),
        };
    }

    // Crea (o acumula) un cargo type='fine' que representa la multa congelada al momento
    // en que se pagó la base. El cargo se referencia via source_charge_id para permitir su
    // eliminación automática si el pago original se revierte. El período usado es el mes
    // del pago (asOf), para que los reportes reflejen cuándo se cobró. El constraint
    // UNIQUE(group_id, user_id, period, type) significa que si hay dos cargos pagados en
    // el mismo lote con multas, sus montos se suman en un único cargo fine del período.
    private async freezeFineCharge(
        client: PoolClient, charge: any, groupId: string, sourceChargeId: string, amount: number, asOf: Date,
    ): Promise<void> {
        const { y, m: m0 } = ecuadorYMD(asOf);
        const period = `${y}-${String(m0 + 1).padStart(2, '0')}`;
        const dueDate = asOf; // vence en la fecha del pago (congelado)

        this.logger.log(
            `Congelando multa de $${amount.toFixed(2)} para usuario ${charge.user_id} ` +
            `(cargo fuente: ${sourceChargeId}, período: ${period})`,
        );

        await client.query(
            `INSERT INTO charges
                (group_id, user_id, type, amount, due_date, period, status, notes, source_charge_id, created_at)
             VALUES ($1, $2, 'fine', $3, $4, $5, 'pending', $6, $7, NOW())
             ON CONFLICT (group_id, user_id, period, type)
             DO UPDATE SET
                 amount = charges.amount + EXCLUDED.amount,
                 notes  = EXCLUDED.notes,
                 source_charge_id = EXCLUDED.source_charge_id,
                 updated_at = NOW()
             WHERE charges.status = 'pending'`,
            [
                groupId,
                charge.user_id,
                amount,
                dueDate,
                period,
                `Multa congelada al pagar cargo vencido (${charge.type}, ${charge.period || ''})`,
                sourceChargeId,
            ],
        );
    }
}
