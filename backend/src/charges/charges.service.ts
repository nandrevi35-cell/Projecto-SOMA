import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { HumanizationService } from '../humanization/humanization.service';
import { checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, computeFineBase } from '../notifications/fine-utils';
import { buildClosureReportMessage } from './closure-report';

// Redondea a centavos justo después de sumar/restar montos en punto flotante. Sin esto,
// acumular varios pagos parciales (ej. 33.33 + 33.33 + 33.34) puede dar un resultado
// microscópicamente distinto del total exacto (ej. 99.99999999999999 en vez de 100), lo
// que hace que "pagado >= total" falle y el cargo quede en 'partial' para siempre aunque
// esté saldado en la práctica.
export const roundCents = (n: number): number => Math.round(n * 100) / 100;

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
    // Solo lo setea AutoApplyService (Fase 8B) -- distingue en vouchers.source un pago
    // que de verdad se aplicó sin intervención humana, de uno que el admin confirmó a
    // mano desde el panel aunque haya venido de un comprobante de WhatsApp
    // (source='whatsapp_auto' de siempre). Necesario para el tope diario de seguridad
    // y para el panel de Eventos (Fase 8G), que quiere distinguir ambos casos.
    autoApplied?: boolean
}

@Injectable()
export class ChargesService {
    private readonly logger = new Logger(ChargesService.name);

    constructor(
        private db: DatabaseService,
        private notificationQueue: NotificationQueueService,
        private humanization: HumanizationService,
    ) { }

    async migrateVoucherUrl() {
        console.log('Running Migration: Adding voucher_url to charges table...');
        try {
            await this.db.query('ALTER TABLE charges ADD COLUMN IF NOT EXISTS voucher_url TEXT;');
            return { success: true, message: 'Migration applied: voucher_url column added.' };
        } catch (err) {
            console.error('Migration failed:', err);
            return { success: false, error: err.message };
        }
    }

    async createBulkCharges(charges: any[]) {
        if (!charges.length) return { created: 0, charges: [] };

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
                    DO UPDATE SET 
                        amount = EXCLUDED.amount, 
                        due_date = EXCLUDED.due_date,
                        updated_at = NOW()
                    WHERE charges.status = 'pending'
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

    async deleteMonthlyCharges(groupId: string, period: string) {
        console.log(`Deleting charges for group ${groupId} and period ${period}`);
        const result = await this.db.query(
            'DELETE FROM charges WHERE group_id = $1 AND period = $2',
            [groupId, period]
        );
        return { deleted: (result as any).rowCount };
    }

    async getGroupChargesByPeriod(groupId: string, period: string) {
        const result = await this.db.query(
            `SELECT c.*, 
                    u.first_name, 
                    u.middle_name as second_name,
                    u.second_name as last_name, 
                    u.second_last_name, 
                    u.telefono, 
                    u.cedula as user_identificacion
             FROM charges c
             JOIN users u ON c.user_id = u.id
             WHERE c.group_id = $1 AND c.period = $2`,
            [groupId, period]
        );
        return result.rows;
    }

    async getChargesByGroup(groupId: string) {
        const result = await this.db.query(
            `SELECT c.*,
                    u.first_name,
                    u.middle_name as second_name,
                    u.second_name as last_name,
                    u.second_last_name,
                    u.telefono,
                    COALESCE(it.transferred_out, 0) as transferred_out
             FROM charges c
             LEFT JOIN users u ON c.user_id = u.id
             LEFT JOIN (
                 SELECT from_charge_id, SUM(amount) as transferred_out
                 FROM internal_transfers
                 GROUP BY from_charge_id
             ) it ON it.from_charge_id = c.id
             WHERE c.group_id = $1
             ORDER BY c.due_date DESC, u.second_name, u.first_name`,
            [groupId]
        );
        return result.rows;
    }

    async getChargesByUser(userId: string) {
        const result = await this.db.query(
            `SELECT c.*, g.name as group_name
             FROM charges c
             LEFT JOIN savings_groups g ON c.group_id = g.id
             WHERE c.user_id = $1
             ORDER BY c.due_date DESC`,
            [userId]
        );
        return result.rows;
    }

    async getChargesByUserInGroup(userId: string, groupId: string) {
        const result = await this.db.query(
            `SELECT c.*, g.name as group_name
             FROM charges c
             LEFT JOIN savings_groups g ON c.group_id = g.id
             WHERE c.user_id = $1 AND c.group_id = $2
             ORDER BY c.due_date DESC`,
            [userId, groupId]
        );
        return result.rows;
    }

    async migrateToMultiVouchers() {
        console.log('Migrating existing charges to multi-voucher system...');
        const charges = await this.db.query('SELECT id, voucher_url, paid_amount, notes, paid_at FROM charges WHERE voucher_url IS NOT NULL');
        let count = 0;
        for (const row of charges.rows) {
            const exists = await this.db.query('SELECT 1 FROM voucher_allocations WHERE charge_id = $1', [row.id]);
            if (exists.rows.length === 0) {
                const amount = Number(row.paid_amount || 0);
                const vRes = await this.db.query(
                    'INSERT INTO vouchers (url, amount, notes, created_at) VALUES ($1, $2, $3, $4) RETURNING id',
                    [null, amount, row.notes, row.paid_at || new Date()]
                );
                const voucherId = vRes.rows[0].id;
                await this.db.query(
                    'INSERT INTO voucher_allocations (voucher_id, charge_id, amount) VALUES ($1, $2, $3)',
                    [voucherId, row.id, amount]
                );
                count++;
            }
        }
        return { migrated: count };
    }

    // Fase 4 del plan "Valores Independientes": migra retroactivamente las cuotas de
    // préstamo viejas (type='loan_payment', capital+interés combinados) a los dos cargos
    // independientes que el sistema genera desde la Fase 2 (loan_capital/loan_interest).
    // Reutiliza la MISMA fórmula capital_per_month/interest_per_month que ya usan todas
    // las queries de reportes para partir un loan_payment -- el desglose queda 100%
    // consistente con lo que el sistema ya reportaba antes de migrar (aunque el préstamo
    // se haya reestructurado después de generarse esta cuota puntual, ya que los reportes
    // también ignoran eso, ver getGlobalCollections/getMonthlyMetrics). La multa nunca se
    // reparte -- va entera al cargo de interés (mismo criterio: capital no genera multa).
    // Todo o nada por grupo: una sola transacción; dryRun=true reporta sin comprometer
    // nada (ROLLBACK al final).
    async migrateLoanPaymentSplit(groupId: string, dryRun: boolean) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            const chargesRes = await client.query(
                `SELECT c.*, l.amount as loan_amount, l.interest_rate as loan_interest_rate, l.term_months as loan_term_months
                 FROM charges c
                 JOIN loans l ON l.id = c.loan_id
                 WHERE c.group_id = $1 AND c.type = 'loan_payment'
                 FOR UPDATE OF c`,
                [groupId]
            );

            let migrated = 0;
            const report: any[] = [];

            for (const charge of chargesRes.rows) {
                const termMonths = Number(charge.loan_term_months) || 1;
                const capitalPerMonth = Number(charge.loan_amount) / termMonths;
                const interestPerMonth = Number(charge.loan_amount) * (Number(charge.loan_interest_rate) / 100);
                const totalPerMonth = capitalPerMonth + interestPerMonth;
                if (totalPerMonth <= 0) {
                    report.push({ chargeId: charge.id, skipped: true, reason: 'totalPerMonth <= 0' });
                    continue;
                }
                const capitalRatio = capitalPerMonth / totalPerMonth;

                const chargeAmount = roundCents(parseFloat(charge.amount));
                const chargePaid = roundCents(parseFloat(charge.paid_amount || 0));

                // Una cuota con interest_waived (condonada, ver LoansService.waiveLoanInterest)
                // ya tiene `amount` reescrito a solo-capital -- partirla con el ratio teórico
                // del préstamo la corrompería (generaría un interés fantasma sobre un monto
                // que ya es 100% capital). Todo el monto va a capital, interés queda en $0.
                const capitalAmount = charge.interest_waived ? chargeAmount : roundCents(chargeAmount * capitalRatio);
                const interestAmount = charge.interest_waived ? 0 : roundCents(chargeAmount - capitalAmount);
                const capitalPaid = charge.interest_waived ? chargePaid : roundCents(chargePaid * capitalRatio);
                const interestPaid = charge.interest_waived ? 0 : roundCents(chargePaid - capitalPaid);
                const fineAmount = roundCents(parseFloat(charge.fine_amount || 0));

                const capitalStatus = capitalPaid >= capitalAmount ? 'paid' : (capitalPaid > 0 ? 'partial' : 'pending');
                const interestStatus = interestPaid >= interestAmount ? 'paid' : (interestPaid > 0 ? 'partial' : 'pending');

                const capitalNotes = (charge.notes || '').replace(/^Cuota/, 'Capital');
                const interestNotes = (charge.notes || '').replace(/^Cuota/, 'Interés');

                if (dryRun) {
                    report.push({
                        chargeId: charge.id, period: charge.period, status: charge.status,
                        originalAmount: chargeAmount, capitalAmount, interestAmount,
                        sumMatches: roundCents(capitalAmount + interestAmount) === chargeAmount,
                    });
                    migrated++;
                    continue;
                }

                // ON CONFLICT: caso borde de un socio con OTRO préstamo (ya migrado o ya
                // nuevo, Fase 2) que generó loan_capital/loan_interest en el MISMO período
                // -- se suma, igual que createLoan hace con dos loan_payment del mismo mes.
                const capRes = await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, paid_amount, fine_amount, due_date, period, status, notes, loan_id, paid_at, created_at, updated_at, interest_waived)
                     VALUES ($1,$2,'loan_capital',$3,$4,0,$5,$6,$7,$8,$9,$10,$11,NOW(),$12)
                     ON CONFLICT (group_id, user_id, period, type) DO UPDATE SET
                        amount = charges.amount + EXCLUDED.amount,
                        paid_amount = charges.paid_amount + EXCLUDED.paid_amount,
                        notes = charges.notes || ' | ' || EXCLUDED.notes,
                        updated_at = NOW()
                     RETURNING id`,
                    [charge.group_id, charge.user_id, capitalAmount.toFixed(2), capitalPaid.toFixed(2), charge.due_date, charge.period, capitalStatus, capitalNotes, charge.loan_id, charge.paid_at, charge.created_at, !!charge.interest_waived]
                );
                const capitalChargeId = capRes.rows[0].id;

                const intRes = await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, paid_amount, fine_amount, due_date, period, status, notes, loan_id, paid_at, created_at, updated_at, interest_waived)
                     VALUES ($1,$2,'loan_interest',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW(),$13)
                     ON CONFLICT (group_id, user_id, period, type) DO UPDATE SET
                        amount = charges.amount + EXCLUDED.amount,
                        paid_amount = charges.paid_amount + EXCLUDED.paid_amount,
                        fine_amount = charges.fine_amount + EXCLUDED.fine_amount,
                        notes = charges.notes || ' | ' || EXCLUDED.notes,
                        updated_at = NOW()
                     RETURNING id`,
                    [charge.group_id, charge.user_id, interestAmount.toFixed(2), interestPaid.toFixed(2), fineAmount.toFixed(2), charge.due_date, charge.period, interestStatus, interestNotes, charge.loan_id, charge.paid_at, charge.created_at, !!charge.interest_waived]
                );
                const interestChargeId = intRes.rows[0].id;

                // Partir cada voucher_allocation existente en dos, mismo voucher_id, sin
                // crear dinero nuevo -- mismo patrón que settleMemberSavings.
                const allocsRes = await client.query(
                    `SELECT id, voucher_id, amount, fine_amount FROM voucher_allocations WHERE charge_id = $1 FOR UPDATE`,
                    [charge.id]
                );
                for (const alloc of allocsRes.rows) {
                    const allocAmount = roundCents(parseFloat(alloc.amount));
                    const allocCapital = roundCents(allocAmount * capitalRatio);
                    const allocInterest = roundCents(allocAmount - allocCapital);
                    const allocFine = roundCents(parseFloat(alloc.fine_amount || 0));

                    await client.query(
                        `UPDATE voucher_allocations SET charge_id = $1, amount = $2, fine_amount = 0 WHERE id = $3`,
                        [capitalChargeId, allocCapital.toFixed(2), alloc.id]
                    );
                    await client.query(
                        `INSERT INTO voucher_allocations (voucher_id, charge_id, amount, fine_amount, created_at) VALUES ($1,$2,$3,$4,NOW())`,
                        [alloc.voucher_id, interestChargeId, allocInterest.toFixed(2), allocFine.toFixed(2)]
                    );
                }

                await client.query('DELETE FROM charges WHERE id = $1', [charge.id]);
                migrated++;
                report.push({ chargeId: charge.id, capitalChargeId, interestChargeId, period: charge.period });
            }

            if (dryRun) {
                await client.query('ROLLBACK');
            } else {
                await client.query('COMMIT');
            }
            return { dryRun, migrated, totalFound: chargesRes.rows.length, report };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    async updateChargeStatus(chargeId: string, status: string, paidAmount?: number, fineAmount?: number, voucherUrl?: string, notes?: string, paidAt?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            // Bloquea la fila del charge para que dos pagos simultáneos no se pisen al sumar paid_amount.
            const currentChargeRes = await client.query('SELECT amount, paid_amount, fine_amount FROM charges WHERE id = $1 FOR UPDATE', [chargeId]);
            if (currentChargeRes.rows.length === 0) {
                await client.query('ROLLBACK');
                return { error: 'Charge not found' };
            }

            const current = currentChargeRes.rows[0];
            const totalToPay = Number(current.amount);
            const previouslyPaid = Number(current.paid_amount || 0);

            let newStatus = status;
            let finalPaidAmount = previouslyPaid;

            if (paidAmount !== undefined) {
                finalPaidAmount = roundCents(previouslyPaid + Number(paidAmount));
                if (finalPaidAmount >= totalToPay) {
                    newStatus = 'paid';
                } else if (finalPaidAmount > 0) {
                    newStatus = 'partial';
                }
            }

            if (voucherUrl && paidAmount !== undefined && Number(paidAmount) > 0) {
                let voucherId;
                let voucherDate = paidAt ? new Date(paidAt) : new Date();

                if (notes && notes.startsWith('{')) {
                    try {
                        const parsed = JSON.parse(notes);
                        if (parsed.recordedAt) voucherDate = new Date(parsed.recordedAt);
                    } catch (e) { }
                }

                const vRes = await client.query(
                    `INSERT INTO vouchers (url, amount, notes, date, created_at)
                     VALUES ($1, $2, $3, $4, NOW())
                     RETURNING id`,
                    [null, paidAmount, notes, voucherDate]
                );
                voucherId = vRes.rows[0].id;

                await client.query(
                    'INSERT INTO voucher_allocations (voucher_id, charge_id, amount) VALUES ($1, $2, $3)',
                    [voucherId, chargeId, paidAmount]
                );
            }

            let query = `UPDATE charges SET status = $1, updated_at = NOW()`;
            const params: any[] = [newStatus, chargeId];

            if (newStatus === 'paid') {
                if (paidAt) {
                    query += `, paid_at = $${params.length + 1}`;
                    params.push(paidAt);
                } else {
                    query += `, paid_at = NOW()`;
                }
            }

            if (paidAmount !== undefined) {
                query += `, paid_amount = $${params.length + 1}`;
                params.push(finalPaidAmount);
            }

            if (fineAmount !== undefined) {
                query += `, fine_amount = $${params.length + 1}`;
                params.push(fineAmount);
            }

            if (voucherUrl !== undefined) {
                query += `, voucher_url = $${params.length + 1}`;
                params.push(null);
            }

            if (notes !== undefined) {
                query += `, notes = $${params.length + 1}`;
                params.push(notes);
            }

            query += ` WHERE id = $2 RETURNING *`;
            const result = await client.query(query, params);
            const updatedCharge = result.rows[0];

            // Auto-complete loan: si esta cuota quedó pagada, revisa si TODAS las cuotas del
            // préstamo ya están pagadas -- soporta tanto el modelo viejo (un solo cargo
            // 'loan_payment' combinado) como el nuevo (Fase 2: 'loan_capital'/'loan_interest'
            // independientes, ambos deben estar 'paid' para dar el préstamo por completado).
            if (updatedCharge && ['loan_payment', 'loan_capital', 'loan_interest'].includes(updatedCharge.type) && updatedCharge.status === 'paid') {
                // loan_id es la relación real (siempre poblada por createLoan/restructureLoan/
                // la migración de Fase 4) -- se prefiere sobre parsear notes, que solo queda
                // como respaldo para cargos muy antiguos que no lo tuvieran seteado.
                const loanId = updatedCharge.loan_id || updatedCharge.notes?.match(/Préstamo\s+([a-f0-9-]+)/i)?.[1];
                if (loanId) {
                    const cuotaStats = await client.query(
                        `SELECT
                        COUNT(*) as total,
                        COUNT(*) FILTER (WHERE status = 'paid') as paid
                     FROM charges
                     WHERE type IN ('loan_payment', 'loan_capital', 'loan_interest')
                       AND (loan_id = $1 OR notes ILIKE $2)`,
                        [loanId, `%${loanId}%`]
                    );
                    const { total, paid } = cuotaStats.rows[0];
                    if (Number(total) > 0 && Number(paid) === Number(total)) {
                        await client.query(
                            `UPDATE loans SET status = 'paid', updated_at = NOW() WHERE id = $1 AND status != 'paid'`,
                            [loanId]
                        );
                        console.log(`[AUTO-COMPLETE] Loan ${loanId} marked as paid (${paid}/${total} cuotas)`);
                    }
                }
            }

            await client.query('COMMIT');
            return updatedCharge;
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error en updateChargeStatus:', error);
            throw error;
        } finally {
            client.release();
        }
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

    async deleteVoucherAllocation(allocationId: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            const allocRes = await client.query('SELECT * FROM voucher_allocations WHERE id = $1', [allocationId]);
            if (allocRes.rows.length === 0) {
                await client.query('ROLLBACK');
                return { error: 'Allocation not found' };
            }

            const alloc = allocRes.rows[0];
            const chargeId = alloc.charge_id;
            const amountToRemove = Number(alloc.amount);

            await client.query('DELETE FROM voucher_allocations WHERE id = $1', [allocationId]);

            // Bloquea la fila del charge mientras se recalcula paid_amount para evitar
            // que un pago concurrente lea un valor a medio actualizar.
            const chargeRes = await client.query('SELECT amount, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [chargeId]);
            const charge = chargeRes.rows[0];
            const totalAmount = Number(charge.amount);
            const currentPaid = Number(charge.paid_amount || 0);
            const newPaid = roundCents(Math.max(0, currentPaid - amountToRemove));

            let newStatus = 'pending';
            if (newPaid >= totalAmount) newStatus = 'paid';
            else if (newPaid > 0) newStatus = 'partial';

            // $2 no se puede reusar en `SET status = $2` (tipado varchar por la columna) y
            // en `CASE WHEN $2 = 'paid'` (comparación contra literal text) -- Postgres
            // deduce dos tipos distintos para el mismo parámetro y tira "inconsistent
            // types deduced for parameter $2 (text versus character varying)" al ejecutar,
            // abortando la transacción de reversa. El flag va en su propio parámetro (misma
            // corrección ya aplicada en los UPDATE de notification_logs).
            await client.query(
                `UPDATE charges SET
                    paid_amount = $1,
                    status = $2,
                    paid_at = CASE WHEN $4 THEN paid_at ELSE NULL END,
                    updated_at = NOW()
                 WHERE id = $3`,
                [newPaid, newStatus, chargeId, newStatus === 'paid']
            );

            const nextAlloc = await client.query(
                'SELECT v.url FROM vouchers v JOIN voucher_allocations va ON v.id = va.voucher_id WHERE va.charge_id = $1 ORDER BY v.created_at DESC LIMIT 1',
                [chargeId]
            );
            const nextUrl = nextAlloc.rows[0]?.url || null;
            await client.query('UPDATE charges SET voucher_url = $1 WHERE id = $2', [nextUrl, chargeId]);

            await client.query('COMMIT');
            return { success: true, newPaid, newStatus };
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Error en deleteVoucherAllocation:', error);
            throw error;
        } finally {
            client.release();
        }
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
        const allocRes = await this.db.query('SELECT 1 FROM voucher_allocations WHERE charge_id = $1 LIMIT 1', [chargeId]);
        if (allocRes.rows.length > 0) {
            throw new ConflictException('Este cargo ya tiene un pago registrado -- eliminá el comprobante correspondiente desde Historial antes de borrar el cargo.');
        }
        await this.db.query('DELETE FROM charges WHERE id = $1', [chargeId]);
        return { success: true };
    }

    // Panel de Suspensión (Fase 4): compensa el ahorro consolidado de un socio
    // (fee/agasajo con status='paid') contra sus deudas pendientes (fee/agasajo/
    // adminFee/loan_payment) REASIGNANDO las voucher_allocations existentes en vez
    // de crear un pago nuevo. Es la única forma de no inflar getGlobalCollections/
    // getLiquidity: ese dinero YA fue contado como recaudado en su tipo original
    // (fee/agasajo); crear un voucher nuevo por el mismo valor para "pagar" la
    // deuda lo contaría dos veces. Al mover la allocation, el total
    // SUM(voucher_allocations) del grupo no cambia -- solo se reclasifica de qué
    // cargo se considera cubierto. Esto puede reabrir una cuota de un mes ya
    // cerrado como 'partial'/'pending' (comportamiento esperado y confirmado).
    // Panel de Suspensión (Fase 6): resuelve el grupo familiar plano de un socio a
    // partir de group_members.family_head_id -- mismo patrón que
    // MemberPaymentPanel.tsx getFamilyMembers en el frontend (jefe + dependientes
    // directos, sin resolver cadenas de más de un nivel, igual que el resto de la
    // app). Si el socio no tiene relación familiar, devuelve solo su propio id.
    private async resolveFamilyMemberIds(client: PoolClient, groupId: string, userId: string): Promise<string[]> {
        const res = await client.query(
            `WITH target AS (
                SELECT COALESCE(
                    (SELECT family_head_id FROM group_members WHERE group_id = $1 AND user_id = $2),
                    $2
                ) AS head_id
             )
             SELECT DISTINCT gm.user_id
             FROM group_members gm, target t
             WHERE gm.group_id = $1 AND (gm.user_id = t.head_id OR gm.family_head_id = t.head_id)`,
            [groupId, userId]
        );
        const ids = res.rows.map((r: any) => r.user_id);
        return ids.length > 0 ? ids : [userId];
    }

    // Panel de Suspensión, nivel 2: liquida ahorro (fee/agasajo pagados) contra deuda
    // pendiente de un socio, opcionalmente cruzando con otros miembros del grupo
    // (linkedUserIds). A diferencia de la versión anterior, esto NUNCA parte ni
    // reasigna voucher_allocations -- cada traspaso queda como una fila propia en
    // internal_transfers (ledger), y el cargo-fuente (la cuota de ahorro ya pagada)
    // no se toca en absoluto: su paid_amount/status permanecen exactamente como
    // estaban, así que un mes ya reportado como cobrado nunca se reabre. El "ahorro
    // reclamable" de una cuota se calcula restando lo que ya se transfirió antes
    // desde ella (SUM(internal_transfers.amount) por from_charge_id), no leyendo
    // voucher_allocations.
    //
    // linkedUserIds: si se pasa, define el conjunto exacto de socios cuyo ahorro se
    // puede usar como fuente y cuyas deudas pueden ser destino (validado contra
    // group_id) -- reemplaza tanto el caso individual ([anchorUserId]) como el caso
    // familiar (pasar el resultado de resolveFamilyMemberIds) con la misma función:
    // ya no hace falta un método separado para liquidación familiar. Si no se pasa,
    // el default sigue siendo la familia de anchorUserId (mismo comportamiento de
    // siempre para el caso común).
    //
    // chargeIds: selección puntual desde el modal "Pagar con ahorro" del Panel de
    // Suspensión -- si se pasa, solo esas deudas pueden ser destino del ahorro (el
    // resto de deudas pendientes queda intacto aunque el ahorro alcance). El orden
    // de pago (más antigua primero) y el "paga lo que alcance" ya son el
    // comportamiento del algoritmo -- restringir el universo de targets basta.
    async settleMemberSavings(
        groupId: string,
        anchorUserId: string,
        asOfDate?: string,
        settledBy?: string,
        chargeIds?: string[],
        linkedUserIds?: string[],
    ) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            let familyIds: string[];
            if (linkedUserIds && linkedUserIds.length > 0) {
                // Validar contra group_id: un admin no debería poder cruzar ahorro/deuda
                // con un user_id que no pertenece a este grupo, aunque el frontend ya
                // filtre la lista al armar el picker.
                const validRes = await client.query(
                    `SELECT user_id FROM group_members WHERE group_id = $1 AND user_id = ANY($2::uuid[])`,
                    [groupId, linkedUserIds]
                );
                familyIds = validRes.rows.map((r: any) => r.user_id);
                if (!familyIds.includes(anchorUserId)) familyIds.push(anchorUserId);
            } else {
                familyIds = await this.resolveFamilyMemberIds(client, groupId, anchorUserId);
            }

            const groupRes = await client.query('SELECT modules_config FROM savings_groups WHERE id = $1', [groupId]);
            const groupConfig = groupRes.rows[0]?.modules_config || {};
            const now = asOfDate ? new Date(asOfDate) : new Date();

            const chargesRes = await client.query(
                `SELECT c.*, l.amount as loan_amount, l.interest_rate as loan_interest_rate
                 FROM charges c
                 LEFT JOIN loans l ON l.id = c.loan_id
                 WHERE c.group_id = $1 AND c.user_id = ANY($2::uuid[])
                 FOR UPDATE OF c`,
                [groupId, familyIds]
            );

            const chargeIdsInScope = chargesRes.rows.map((c: any) => c.id);
            const transferredRes = chargeIdsInScope.length > 0
                ? await client.query(
                    `SELECT from_charge_id, SUM(amount) as total FROM internal_transfers
                     WHERE from_charge_id = ANY($1::uuid[]) GROUP BY from_charge_id`,
                    [chargeIdsInScope]
                )
                : { rows: [] };
            const transferredByCharge = new Map<string, number>(
                transferredRes.rows.map((r: any) => [r.from_charge_id, roundCents(parseFloat(r.total))])
            );

            const sources = chargesRes.rows
                .filter((c: any) => ['fee', 'agasajo'].includes(c.type) && c.status === 'paid')
                .sort((a: any, b: any) => String(a.period || '').localeCompare(String(b.period || '')))
                .map((c: any) => ({
                    charge: c,
                    // Ahorro reclamable = monto total de la cuota (ya pagada) menos lo que
                    // ya se transfirió antes desde ella -- la fila del cargo nunca cambia,
                    // así que esto es lo único que rastrea "cuánto queda disponible".
                    remaining: roundCents(parseFloat(c.amount) - (transferredByCharge.get(c.id) || 0)),
                }))
                .filter((s: any) => s.remaining > 0);

            const targets = chargesRes.rows
                .filter((c: any) => ['fee', 'agasajo', 'adminFee', 'loan_payment', 'loan_capital', 'loan_interest', 'fine'].includes(c.type) && ['pending', 'partial'].includes(c.status))
                .filter((c: any) => !chargeIds || chargeIds.includes(c.id))
                // Sin chargeIds (liquidación automática de todo lo pendiente): más antigua
                // primero. Con chargeIds (el admin eligió puntualmente qué pagar desde el
                // modal): respetar el orden exacto en que las seleccionó -- el ahorro se
                // reparte en ese orden, no por fecha.
                .sort((a: any, b: any) => chargeIds
                    ? chargeIds.indexOf(a.id) - chargeIds.indexOf(b.id)
                    : new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
                .map((c: any) => {
                    // paid_amount puede incluir una multa YA cobrada (fine_amount) -- restarla
                    // evita confundir "multa preservada" con "base ya pagada" y subestimar lo
                    // que falta.
                    const remainingBase = roundCents(parseFloat(c.amount) - (parseFloat(c.paid_amount || 0) - parseFloat(c.fine_amount || 0)));
                    let fine = 0;
                    if (!c.interest_waived && checkOverdue({ type: c.type, status: c.status, due_date: c.due_date }, now)) {
                        const days = calculateDaysOverdue(new Date(c.due_date), now);
                        const fineConfig = getFineConfig(c.type, groupConfig);
                        // Fórmula única: ver fine-utils.ts computeFineBase
                        const fineBase = computeFineBase(c, (c.loan_amount && Number(c.loan_amount) > 0) ? { amount: c.loan_amount, interest_rate: c.loan_interest_rate } : null);
                        fine = roundCents(calculateFineFromDays(fineBase, days, fineConfig));
                    }
                    return { charge: c, owed: roundCents(remainingBase + fine), fine, remainingBase };
                })
                .filter((t: any) => t.owed > 0);

            const favorBefore = roundCents(sources.reduce((s: number, x: any) => s + x.remaining, 0));
            const debtBefore = roundCents(targets.reduce((s: number, x: any) => s + x.owed, 0));
            const netAfter = roundCents(favorBefore - debtBefore);
            const offsetBudget = roundCents(Math.min(favorBefore, debtBefore));

            if (offsetBudget <= 0) {
                await client.query('ROLLBACK');
                return { applied: 0, favorBefore, debtBefore, netAfter, touchedSources: [], touchedTargets: [], linkedUserIds: familyIds };
            }

            let sIdx = 0, tIdx = 0;
            let sourceLeft = sources[0]?.remaining || 0;
            let targetLeft = targets[0]?.owed || 0;
            // Multa del target actual aún sin "asignar" a ninguna fila de internal_transfers
            // -- no importa a qué chunk específico se la carguemos (varios chunks/fuentes
            // pueden financiar el mismo target), solo que la suma de fine_amount de sus filas
            // termine dando t.fine. Se carga en los primeros chunks hasta agotarla.
            let targetFineLeft = targets[0]?.fine || 0;
            let remainingBudget = offsetBudget;

            const touchedSources: any[] = [];
            const touchedTargets: any[] = [];
            const transferIds: string[] = [];
            // Snapshot para deshacer (undoSettleSavings): solo hace falta registrar los
            // cambios del lado destino -- el lado fuente nunca se modifica, así que no hay
            // nada que restaurar ahí. Deshacer un traspaso es simplemente borrar sus filas
            // de internal_transfers y devolver el cargo-destino a su estado "before".
            const chargeChanges: any[] = [];

            const finalizeTarget = async () => {
                const t = targets[tIdx];
                const newPaid = roundCents(parseFloat(t.charge.paid_amount || 0) + t.owed);
                await client.query(
                    `UPDATE charges SET paid_amount = $1, fine_amount = $2, status = 'paid', paid_at = $3, updated_at = NOW() WHERE id = $4`,
                    [newPaid.toFixed(2), t.fine.toFixed(2), now, t.charge.id]
                );
                touchedTargets.push({ id: t.charge.id, userId: t.charge.user_id, type: t.charge.type, period: t.charge.period, covered: t.owed, fine: t.fine });
                chargeChanges.push({
                    id: t.charge.id,
                    paidAmountBefore: roundCents(parseFloat(t.charge.paid_amount || 0)),
                    statusBefore: t.charge.status,
                    fineAmountBefore: roundCents(parseFloat(t.charge.fine_amount || 0)),
                    paidAtBefore: t.charge.paid_at,
                    paidAmountAfter: newPaid,
                    statusAfter: 'paid',
                    fineAmountAfter: roundCents(parseFloat(t.fine.toFixed(2))),
                    paidAtAfter: now.toISOString(),
                });
            };

            while (remainingBudget > 0 && sIdx < sources.length && tIdx < targets.length) {
                const chunk = roundCents(Math.min(sourceLeft, targetLeft, remainingBudget));
                if (chunk <= 0) break;

                const src = sources[sIdx].charge;
                const tgt = targets[tIdx].charge;
                const fineChunk = roundCents(Math.min(chunk, targetFineLeft));
                const insertRes = await client.query(
                    `INSERT INTO internal_transfers (group_id, from_charge_id, to_charge_id, from_user_id, to_user_id, from_type, to_type, amount, fine_amount, date)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
                    [groupId, src.id, tgt.id, src.user_id, tgt.user_id, src.type, tgt.type, chunk.toFixed(2), fineChunk.toFixed(2), now]
                );
                transferIds.push(insertRes.rows[0].id);

                sourceLeft = roundCents(sourceLeft - chunk);
                targetLeft = roundCents(targetLeft - chunk);
                targetFineLeft = roundCents(targetFineLeft - fineChunk);
                remainingBudget = roundCents(remainingBudget - chunk);

                if (sourceLeft <= 0) {
                    touchedSources.push({ id: src.id, userId: src.user_id, type: src.type, period: src.period });
                    sIdx++;
                    if (sIdx < sources.length) sourceLeft = sources[sIdx].remaining;
                }

                if (targetLeft <= 0) {
                    await finalizeTarget();
                    tIdx++;
                    if (tIdx < targets.length) {
                        targetLeft = targets[tIdx].owed;
                        targetFineLeft = targets[tIdx].fine;
                    }
                }
            }

            // El ahorro se agotó (o se llegó al presupuesto elegido) a mitad de un target:
            // finalizeTarget() nunca se llamó para él porque nunca bajó a 0, así que las filas
            // de internal_transfers que ya se insertaron para ese target quedaban huérfanas --
            // el dinero se restaba bien del lado fuente (ahorro reclamable), pero el cargo
            // destino seguía viéndose 100% pending/paid_amount=0 en todos lados (Pagos,
            // Suspensión, "Deudas Pendientes"). Se persiste el avance parcial acumulado. No se
            // toca fine_amount aquí -- igual que un pago parcial normal por voucher, la multa
            // de un cargo 'partial' se sigue calculando en vivo, nunca se guarda hasta que el
            // cargo quede 100% pagado (ver finalizeTarget).
            if (tIdx < targets.length && targetLeft < targets[tIdx].owed) {
                const t = targets[tIdx];
                const appliedAmount = roundCents(t.owed - targetLeft);
                if (appliedAmount > 0) {
                    const newPaid = roundCents(parseFloat(t.charge.paid_amount || 0) + appliedAmount);
                    await client.query(
                        `UPDATE charges SET paid_amount = $1, status = 'partial', updated_at = NOW() WHERE id = $2`,
                        [newPaid.toFixed(2), t.charge.id]
                    );
                    touchedTargets.push({ id: t.charge.id, userId: t.charge.user_id, type: t.charge.type, period: t.charge.period, covered: appliedAmount, fine: 0 });
                    chargeChanges.push({
                        id: t.charge.id,
                        paidAmountBefore: roundCents(parseFloat(t.charge.paid_amount || 0)),
                        statusBefore: t.charge.status,
                        fineAmountBefore: roundCents(parseFloat(t.charge.fine_amount || 0)),
                        paidAtBefore: t.charge.paid_at,
                        paidAmountAfter: newPaid,
                        statusAfter: 'partial',
                        fineAmountAfter: roundCents(parseFloat(t.charge.fine_amount || 0)),
                        paidAtAfter: t.charge.paid_at,
                    });
                }
            }

            const logRes = await client.query(
                `INSERT INTO member_action_log (group_id, user_id, action_type, snapshot, performed_by)
                 VALUES ($1, $2, 'settle_savings', $3, $4) RETURNING id`,
                [groupId, anchorUserId, JSON.stringify({ linkedUserIds: familyIds, transferIds, chargeChanges }), settledBy || null]
            );
            if (transferIds.length > 0) {
                await client.query(
                    `UPDATE internal_transfers SET action_id = $1 WHERE id = ANY($2::uuid[])`,
                    [logRes.rows[0].id, transferIds]
                );
            }

            await client.query(
                `INSERT INTO member_settlements (group_id, user_id, applied_amount, favor_before, debt_before, net_after, settled_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [groupId, anchorUserId, offsetBudget, favorBefore, debtBefore, netAfter, settledBy || null]
            );

            await client.query('COMMIT');
            return { applied: offsetBudget, favorBefore, debtBefore, netAfter, touchedSources, touchedTargets, linkedUserIds: familyIds };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // Panel de Suspensión: borra los aportes (type='fee') pendientes/parciales de un
    // socio que ya no va a participar -- nunca preventivo/futuro, exactamente lo que
    // hoy le falta por pagar. Misma regla que deleteCharge (no se toca un cargo con
    // pagos ya aplicados vía voucher_allocations), pero en lote: los que sí tienen
    // pago se reportan como omitidos en vez de abortar todo el borrado, porque el
    // admin puede tener una mezcla de cuotas limpias y cuotas con abono parcial.
    // chargeIds: selección puntual hecha por el admin desde el modal de detalle por
    // ítem (Aportes/Agasajo/Administrativo) en el Panel de Suspensión -- ya no borra
    // "todos los pendientes" de un tipo, solo los cargos elegidos explícitamente.
    async deletePendingFeesForMember(groupId: string, userId: string, chargeIds: string[], performedBy?: string, asOfDate?: string): Promise<{ deleted: number; skipped: { id: string; period: string }[]; frozenFines: number }> {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            // SELECT * (no solo id/período): la fila completa es el snapshot que permite
            // deshacer -- reinsertarla idéntica, con su mismo id, si el admin se equivoca.
            const candidatesRes = await client.query(
                `SELECT * FROM charges
                 WHERE group_id = $1 AND user_id = $2 AND type IN ('fee', 'agasajo', 'adminFee')
                   AND status IN ('pending', 'partial') AND id = ANY($3::uuid[])
                 FOR UPDATE`,
                [groupId, userId, chargeIds]
            );

            const skipped: { id: string; period: string }[] = [];
            const toDelete: any[] = [];
            for (const row of candidatesRes.rows) {
                const allocRes = await client.query('SELECT 1 FROM voucher_allocations WHERE charge_id = $1 LIMIT 1', [row.id]);
                if (allocRes.rows.length > 0) {
                    skipped.push({ id: row.id, period: row.period });
                    continue;
                }
                toDelete.push(row);
            }

            // La multa de una cuota pendiente nunca vive en su propia fila -- se calcula
            // en vivo desde due_date (ver fine-utils.ts). Si se borra la cuota sin más, esa
            // penalización ya devengada desaparece silenciosamente. En vez de eso, se
            // "congela" en un cargo type='fine' nuevo (monto fijo, no vuelve a generar
            // multa sobre sí mismo -- ver getFineConfig) que queda pendiente de cobro
            // aparte, como cualquier otro cargo.
            const frozenFines: any[] = [];
            if (toDelete.length > 0) {
                const groupRes = await client.query('SELECT modules_config FROM savings_groups WHERE id = $1', [groupId]);
                const groupConfig = groupRes.rows[0]?.modules_config || {};
                const now = asOfDate ? new Date(asOfDate) : new Date();

                for (const charge of toDelete) {
                    if (charge.interest_waived) continue;
                    if (!checkOverdue({ type: charge.type, status: charge.status, due_date: charge.due_date }, now)) continue;
                    const remainingBase = roundCents(parseFloat(charge.amount) - (parseFloat(charge.paid_amount || 0) - parseFloat(charge.fine_amount || 0)));
                    const days = calculateDaysOverdue(new Date(charge.due_date), now);
                    const fineConfig = getFineConfig(charge.type, groupConfig);
                    const fine = roundCents(calculateFineFromDays(remainingBase, days, fineConfig));
                    if (fine <= 0) continue;

                    // period propio (no el de la cuota original): "type='fine'" comparte la
                    // restricción UNIQUE(group_id,user_id,period,type) con todos los demás
                    // cargos -- si dos cuotas de tipos distintos del mismo período se omiten
                    // juntas, ambas generarían type='fine' con el mismo período y chocarían.
                    const finePeriod = `${charge.period}-multa-${charge.type}`;
                    const insertRes = await client.query(
                        `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, paid_amount, notes, created_at, updated_at)
                         VALUES ($1, $2, 'fine', $3, NOW(), $4, 'pending', 0, $5, NOW(), NOW())
                         RETURNING *`,
                        [groupId, userId, fine.toFixed(2), finePeriod, `Multa congelada -- cuota omitida de ${charge.period}`]
                    );
                    frozenFines.push(insertRes.rows[0]);
                }
            }

            if (toDelete.length > 0) {
                await client.query('DELETE FROM charges WHERE id = ANY($1::uuid[])', [toDelete.map(c => c.id)]);
                await client.query(
                    `INSERT INTO member_action_log (group_id, user_id, action_type, snapshot, performed_by)
                     VALUES ($1, $2, 'delete_pending_fees', $3, $4)`,
                    [groupId, userId, JSON.stringify({ charges: toDelete, frozenFines }), performedBy || null]
                );
            }

            await client.query('COMMIT');
            return { deleted: toDelete.length, skipped, frozenFines: frozenFines.length };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // Panel de Suspensión (Fase 5): historial de acciones deshacibles de un socio,
    // más recientes primero.
    async getMemberActionLog(groupId: string, userId: string) {
        const res = await this.db.query(
            `SELECT * FROM member_action_log WHERE group_id = $1 AND user_id = $2 ORDER BY performed_at DESC LIMIT 50`,
            [groupId, userId]
        );
        return res.rows;
    }

    // Deshace una entrada de member_action_log según su action_type. Todo o nada:
    // si el estado actual de cualquier cargo/allocation tocado ya no coincide con
    // el snapshot "after" guardado (alguien pagó algo, se generaron cuotas nuevas,
    // etc.), se aborta la transacción completa sin modificar nada.
    async undoMemberAction(actionLogId: string, undoneBy?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            const logRes = await client.query('SELECT * FROM member_action_log WHERE id = $1 FOR UPDATE', [actionLogId]);
            if (logRes.rows.length === 0) {
                await client.query('ROLLBACK');
                throw new NotFoundException('Registro de acción no encontrado');
            }
            const log = logRes.rows[0];
            if (log.undone_at) {
                await client.query('ROLLBACK');
                throw new ConflictException('Esta acción ya fue deshecha anteriormente.');
            }
            const snapshot = log.snapshot;

            if (log.action_type === 'delete_pending_fees') {
                await this.undoDeletePendingFees(client, snapshot);
            } else if (log.action_type === 'waive_interest') {
                await this.undoWaiveInterest(client, snapshot);
            } else if (log.action_type === 'settle_savings') {
                await this.undoSettleSavings(client, snapshot);
            } else if (log.action_type === 'consolidate_loan_capital') {
                await this.undoConsolidateLoanCapital(client, snapshot);
            } else {
                await client.query('ROLLBACK');
                throw new ConflictException(`Tipo de acción desconocido: ${log.action_type}`);
            }

            await client.query(
                `UPDATE member_action_log SET undone_at = NOW(), undone_by = $1 WHERE id = $2`,
                [undoneBy || null, actionLogId]
            );

            await client.query('COMMIT');
            return { success: true };
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    private async undoDeletePendingFees(client: PoolClient, snapshot: { charges: any[]; frozenFines?: any[] }) {
        for (const charge of snapshot.charges) {
            const conflictRes = await client.query(
                `SELECT 1 FROM charges WHERE group_id = $1 AND user_id = $2 AND period = $3 AND type = $4 AND id != $5`,
                [charge.group_id, charge.user_id, charge.period, charge.type, charge.id]
            );
            if (conflictRes.rows.length > 0) {
                throw new ConflictException(
                    `No se puede deshacer: ya existe otro cargo de tipo '${charge.type}' para el periodo ${charge.period} de este socio (se generaron cuotas nuevas desde que se eliminó).`
                );
            }
        }
        // Las multas que se congelaron como cargos nuevos también deben deshacerse --
        // si el admin ya cobró o tocó esa multa, no se puede deshacer (mismo criterio
        // todo-o-nada: aquí se traduce en "debe seguir intacta, pending, sin pagos").
        for (const fine of snapshot.frozenFines || []) {
            const currentRes = await client.query('SELECT status, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [fine.id]);
            if (currentRes.rows.length === 0) {
                throw new ConflictException(`No se puede deshacer: la multa congelada ${fine.id} ya no existe.`);
            }
            const current = currentRes.rows[0];
            if (current.status !== 'pending' || roundCents(parseFloat(current.paid_amount || 0)) !== 0) {
                throw new ConflictException(
                    `No se puede deshacer: la multa congelada del periodo ${fine.period} ya fue tocada (ej. se registró un pago) desde que se generó.`
                );
            }
            const allocRes = await client.query('SELECT 1 FROM voucher_allocations WHERE charge_id = $1 LIMIT 1', [fine.id]);
            if (allocRes.rows.length > 0) {
                throw new ConflictException(`No se puede deshacer: la multa congelada del periodo ${fine.period} ya tiene un comprobante aplicado.`);
            }
        }
        for (const fine of snapshot.frozenFines || []) {
            await client.query('DELETE FROM charges WHERE id = $1', [fine.id]);
        }
        for (const charge of snapshot.charges) {
            await client.query(
                `INSERT INTO charges (id, group_id, user_id, type, amount, due_date, period, status, paid_at, paid_amount, fine_amount, notes, created_at, updated_at, voucher_url, loan_id, interest_waived)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
                [
                    charge.id, charge.group_id, charge.user_id, charge.type, charge.amount, charge.due_date,
                    charge.period, charge.status, charge.paid_at, charge.paid_amount, charge.fine_amount,
                    charge.notes, charge.created_at, charge.updated_at, charge.voucher_url, charge.loan_id,
                    charge.interest_waived,
                ]
            );
        }
    }

    private async undoWaiveInterest(client: PoolClient, snapshot: { loanId: string; charges: any[] }) {
        for (const c of snapshot.charges) {
            const currentRes = await client.query('SELECT amount, status, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [c.id]);
            if (currentRes.rows.length === 0) {
                throw new ConflictException(`No se puede deshacer: la cuota ${c.id} ya no existe.`);
            }
            const current = currentRes.rows[0];
            const matches = roundCents(parseFloat(current.amount)) === roundCents(c.amountAfter)
                && current.status === c.statusAfter
                && roundCents(parseFloat(current.paid_amount || 0)) === roundCents(c.paidAmountAfter);
            if (!matches) {
                throw new ConflictException(
                    `No se puede deshacer: la cuota ${c.id} cambió desde que se condonó el interés (ej. se registró un pago). Estado actual distinto al esperado.`
                );
            }
        }
        for (const c of snapshot.charges) {
            const newStatus = roundCents(c.paidAmountAfter) >= roundCents(c.amountBefore) ? 'paid' : (c.paidAmountAfter > 0 ? 'partial' : 'pending');
            await client.query(
                `UPDATE charges SET amount = $1, interest_waived = false, status = $2, updated_at = NOW() WHERE id = $3`,
                [c.amountBefore.toFixed(2), newStatus, c.id]
            );
        }
    }

    // Deshace consolidateLoanCapital (LoansService): valida que la cuota consolidada
    // siga intacta (sin pagos ni comprobantes nuevos desde que se creó), la borra, y
    // reinserta cada cuota de capital original con su id -- mismo criterio que
    // undoDeletePendingFees para los conflictos de período/tipo.
    private async undoConsolidateLoanCapital(client: PoolClient, snapshot: { loanId: string; deletedCharges: any[]; insertedChargeId: string }) {
        const currentRes = await client.query('SELECT status, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [snapshot.insertedChargeId]);
        if (currentRes.rows.length === 0) {
            throw new ConflictException('No se puede deshacer: la cuota de capital consolidada ya no existe.');
        }
        const current = currentRes.rows[0];
        if (current.status !== 'pending' || roundCents(parseFloat(current.paid_amount || 0)) !== 0) {
            throw new ConflictException('No se puede deshacer: la cuota de capital consolidada ya fue tocada (ej. se registró un pago) desde que se creó.');
        }
        const allocRes = await client.query('SELECT 1 FROM voucher_allocations WHERE charge_id = $1 LIMIT 1', [snapshot.insertedChargeId]);
        if (allocRes.rows.length > 0) {
            throw new ConflictException('No se puede deshacer: la cuota de capital consolidada ya tiene un comprobante aplicado.');
        }

        // La propia cuota consolidada (insertedChargeId) toma el period de la cuota
        // pendiente más antigua que se consolidó (ver consolidateLoanCapital) -- así que
        // SIEMPRE aparece como "conflicto" de esa cuota en particular si no se excluye
        // explícitamente, aunque no sea un cargo generado por otra operación. Se excluye
        // aparte del id de cada cargo a restaurar.
        for (const charge of snapshot.deletedCharges) {
            const conflictRes = await client.query(
                `SELECT 1 FROM charges WHERE group_id = $1 AND user_id = $2 AND period = $3 AND type = $4 AND id != $5 AND id != $6`,
                [charge.group_id, charge.user_id, charge.period, charge.type, charge.id, snapshot.insertedChargeId]
            );
            if (conflictRes.rows.length > 0) {
                throw new ConflictException(
                    `No se puede deshacer: ya existe otro cargo de tipo '${charge.type}' para el periodo ${charge.period} de este socio (se generaron cuotas nuevas desde que se consolidó).`
                );
            }
        }

        await client.query('DELETE FROM charges WHERE id = $1', [snapshot.insertedChargeId]);
        for (const charge of snapshot.deletedCharges) {
            await client.query(
                `INSERT INTO charges (id, group_id, user_id, type, amount, due_date, period, status, paid_at, paid_amount, fine_amount, notes, created_at, updated_at, voucher_url, loan_id, interest_waived)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
                [
                    charge.id, charge.group_id, charge.user_id, charge.type, charge.amount, charge.due_date,
                    charge.period, charge.status, charge.paid_at, charge.paid_amount, charge.fine_amount,
                    charge.notes, charge.created_at, charge.updated_at, charge.voucher_url, charge.loan_id,
                    charge.interest_waived,
                ]
            );
        }
    }

    // Con el ledger (internal_transfers), el cargo-fuente nunca se toca durante la
    // liquidación -- así que deshacerla es mucho más simple que antes: no hay
    // allocations que restaurar ni cargos-fuente que revertir, solo los cargos-destino
    // (chargeChanges) y las filas de internal_transfers que se crearon.
    private async undoSettleSavings(client: PoolClient, snapshot: { transferIds: string[]; chargeChanges: any[] }) {
        // 1. Validar que nada haya cambiado desde la liquidación.
        for (const id of snapshot.transferIds) {
            const res = await client.query('SELECT 1 FROM internal_transfers WHERE id = $1 FOR UPDATE', [id]);
            if (res.rows.length === 0) {
                throw new ConflictException(`No se puede deshacer: parte del traspaso de esta liquidación ya no existe (fue deshecho por otra operación).`);
            }
        }
        for (const c of snapshot.chargeChanges) {
            const res = await client.query('SELECT paid_amount, status, fine_amount FROM charges WHERE id = $1 FOR UPDATE', [c.id]);
            if (res.rows.length === 0) {
                throw new ConflictException(`No se puede deshacer: la cuota ${c.id} ya no existe.`);
            }
            const current = res.rows[0];
            const matches = roundCents(parseFloat(current.paid_amount || 0)) === roundCents(c.paidAmountAfter)
                && current.status === c.statusAfter
                && roundCents(parseFloat(current.fine_amount || 0)) === roundCents(c.fineAmountAfter);
            if (!matches) {
                throw new ConflictException(`No se puede deshacer: la cuota ${c.id} cambió desde que se liquidó (ej. se registró un pago nuevo). No se modificó nada.`);
            }
        }

        // 2. Todo coincide: revertir. Borrar los traspasos y restaurar cada cargo-destino
        //    a su estado previo.
        if (snapshot.transferIds.length > 0) {
            await client.query('DELETE FROM internal_transfers WHERE id = ANY($1::uuid[])', [snapshot.transferIds]);
        }
        for (const c of snapshot.chargeChanges) {
            await client.query(
                `UPDATE charges SET paid_amount = $1, status = $2, fine_amount = $3, paid_at = $4, updated_at = NOW() WHERE id = $5`,
                [c.paidAmountBefore.toFixed(2), c.statusBefore, c.fineAmountBefore.toFixed(2), c.paidAtBefore, c.id]
            );
        }
    }

    async deleteVoucher(voucherUrl: string) {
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
        console.log(`Reverted ${result.rowCount} charges for voucher: ${voucherUrl}`);
        return { reverted: result.rowCount, charges: result.rows };
    }

    // Transaccional con FOR UPDATE (auditoría, hallazgo real: antes corría con queries
    // sueltas sin lock, igual que el resto de mutaciones de este archivo debería). Sin
    // esto, dos borrados concurrentes del mismo voucher -- o un borrado que coincide
    // con un pago nuevo aplicándose al mismo cargo -- podían pisarse al leer/escribir
    // paid_amount, y un fallo a mitad del bucle dejaba cargos parcialmente revertidos
    // sin ningún rollback.
    async deleteVoucherById(id: string, reason?: string, deletedBy?: string): Promise<{ success: boolean }> {
        const client = await this.db.getClient();
        // Un voucher puede cubrir cargos de más de un miembro (pago conjunto de
        // familia, o "sum-agasajo-" que agrupa varios cargos) -- se audita y notifica a
        // CADA miembro afectado, no solo al primero.
        const amountByUser = new Map<string, number>();
        let groupId: string | null = null;
        let voucherAmount = 0;

        try {
            await client.query('BEGIN');

            const voucherRes = await client.query('SELECT * FROM vouchers WHERE id = $1 FOR UPDATE', [id]);
            if (voucherRes.rows.length === 0) {
                await client.query('ROLLBACK');
                throw new NotFoundException('Voucher not found');
            }
            const voucher = voucherRes.rows[0];
            groupId = voucher.group_id || null;
            voucherAmount = Number(voucher.amount);

            const allocationsRes = await client.query('SELECT * FROM voucher_allocations WHERE voucher_id = $1', [id]);

            for (const allocation of allocationsRes.rows) {
                const chargeRes = await client.query('SELECT * FROM charges WHERE id = $1 FOR UPDATE', [allocation.charge_id]);
                const charge = chargeRes.rows[0];
                if (!charge) {
                    this.logger.warn(`Charge ${allocation.charge_id} no encontrado al borrar voucher ${id}`);
                    continue;
                }

                const allocAmount = parseFloat(allocation.amount || '0');
                amountByUser.set(charge.user_id, roundCents((amountByUser.get(charge.user_id) || 0) + allocAmount));

                const currentPaidAmount = parseFloat(charge.paid_amount || '0');
                const newPaidAmount = roundCents(Math.max(0, currentPaidAmount - allocAmount));

                let newStatus = 'pending';
                if (newPaidAmount > 0) {
                    const totalAmount = parseFloat(charge.amount || '0');
                    newStatus = newPaidAmount >= totalAmount ? 'paid' : 'partial';
                }

                await client.query(
                    `UPDATE charges SET
                        paid_amount = $1,
                        status = $2,
                        paid_at = CASE WHEN $1::numeric = 0 THEN NULL ELSE paid_at END,
                        voucher_url = CASE WHEN $1::numeric = 0 THEN NULL ELSE voucher_url END,
                        updated_at = NOW()
                    WHERE id = $3`,
                    [newPaidAmount.toFixed(2), newStatus, charge.id]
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

            await client.query('DELETE FROM voucher_allocations WHERE voucher_id = $1', [id]);
            await client.query('DELETE FROM vouchers WHERE id = $1', [id]);

            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            this.logger.error(`Error al borrar voucher ${id}`, error as Error);
            throw error;
        } finally {
            client.release();
        }

        this.logger.log(`Voucher ${id} eliminado (${amountByUser.size} miembro(s) afectado(s))`);

        // Avisa a CADA miembro afectado -- fire-and-forget, nunca debe hacer fallar el
        // borrado que ya se aplicó.
        for (const [userId, amount] of amountByUser) {
            this.notifyVoucherDeleted(userId, groupId, amount, reason).catch((err) => {
                this.logger.error(`Fallo al notificar borrado de voucher ${id} a usuario ${userId}`, err);
            });
        }

        return { success: true };
    }

    private async notifyVoucherDeleted(userId: string, groupId: string | null, amount: number, reason?: string): Promise<void> {
        try {
            const userRes = await this.db.query('SELECT first_name, telefono FROM users WHERE id = $1', [userId]);
            if (userRes.rows.length === 0) return;
            const { first_name: firstName, telefono: phone } = userRes.rows[0];
            if (!phone) return;

            const reasonText = reason || 'sin motivo especificado';
            const text = `Hola ${firstName || 'Usuario'}, tu comprobante de $${Number(amount).toFixed(2)} fue eliminado por el administrador. Motivo: ${reasonText}. Tus cargos vuelven a figurar pendientes.`;
            const now = new Date();
            const currentPeriodKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, message, status, subtype, period)
                 VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', 'voucher_deleted', $6) RETURNING id`,
                [groupId, userId, firstName || null, phone, text, currentPeriodKey],
            );
            const logId = logRes.rows[0].id;

            this.notificationQueue.enqueue(phone, text, async (success, error) => {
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
            }, { priority: 'high' });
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
    private async buildClosureReportText(groupId: string, userId: string): Promise<{ text: string; phone: string; firstName: string } | null> {
        const userRes = await this.db.query(
            `SELECT u.first_name AS "firstName", u.telefono AS phone, g.name AS "groupName"
             FROM users u, savings_groups g
             WHERE u.id = $1 AND g.id = $2`,
            [userId, groupId]
        );
        if (userRes.rows.length === 0 || !userRes.rows[0].phone) return null;
        const { firstName, phone, groupName } = userRes.rows[0];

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

        const text = buildClosureReportMessage({
            firstName, groupName,
            ahorroPropio: ownSavingsRes.rows[0].total,
            deletedFeesCount, deletedFeesTotal, waivedInterestTotal, consolidated,
            paid: paidRes.rows,
            pending: pendingRes.rows,
        });

        return { text, phone, firstName: firstName || 'Usuario' };
    }

    // Se dispara al suspender un miembro (GroupsService.setMemberSuspension) --
    // fire-and-forget desde ahí, nunca debe bloquear ni hacer fallar la suspensión.
    async sendClosureReport(groupId: string, userId: string): Promise<{ success: boolean; reason?: string }> {
        try {
            const built = await this.buildClosureReportText(groupId, userId);
            if (!built) return { success: false, reason: 'no_phone' };
            const { text, phone, firstName } = built;

            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, message, status, subtype)
                 VALUES ($1, $2, $3, $4, 'custom', $5, 'queued', 'closure_report') RETURNING id`,
                [groupId, userId, firstName, phone, text],
            );
            const logId = logRes.rows[0].id;

            this.notificationQueue.enqueue(phone, text, async (success, error) => {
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
            }, { priority: 'high' });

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
            }

            return { success: true, voucherId, count };

        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Batch payment processing failed:', error);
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
                 WHERE transaction_id = $1 AND COALESCE(bank_name, '') = COALESCE($2, '')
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
                dto.notes,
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

        for (const item of dto.charges) {
            // FOR UPDATE: bloquea la fila para que dos pagos en lote concurrentes
            // sobre el mismo charge no se pisen al sumar paid_amount.
            const chargeRes = await client.query('SELECT amount, paid_amount FROM charges WHERE id = $1 FOR UPDATE', [item.id]);
            if (chargeRes.rows.length === 0) continue;

            const charge = chargeRes.rows[0];
            const totalToPay = Number(charge.amount);
            const previouslyPaid = Number(charge.paid_amount || 0);
            const paymentAmount = Number(item.amount);

            const finalPaidAmount = roundCents(previouslyPaid + paymentAmount);

            let newStatus = 'partial';
            if (finalPaidAmount >= totalToPay) {
                newStatus = 'paid';
            }

            await client.query(
                'INSERT INTO voucher_allocations (voucher_id, charge_id, amount, fine_amount) VALUES ($1, $2, $3, $4)',
                [voucherId, item.id, paymentAmount, item.fine || 0]
            );

            let updateQuery = `
                UPDATE charges
                SET status = $1,
                    paid_amount = $2,
                    fine_amount = $3,
                    updated_at = NOW()
            `;
            const params: any[] = [newStatus, finalPaidAmount, item.fine || 0];

            if (newStatus === 'paid') {
                updateQuery += `, paid_at = $${params.length + 1}`;
                params.push(voucherDate);
            }

            updateQuery += ` WHERE id = $${params.length + 1}`;
            params.push(item.id);

            await client.query(updateQuery, params);
        }

        if (dto.intakeId) {
            // Marca el comprobante como resuelto -- deja de aparecer como
            // pendiente en el roster de "Revisar Pagos" la próxima vez.
            await client.query(
                'UPDATE whatsapp_receipt_intakes SET voucher_id = $1 WHERE id = $2',
                [voucherId, dto.intakeId],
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
    // monto es "el pago" del remitente del intake. Nunca lanza: un problema acá
    // (identidad no resuelta, número inválido) no debe afectar el pago que ya se
    // aplicó y confirmó con éxito. Público -- AutoApplyService (Fase 8B) lo reusa tal
    // cual tras aplicar un pago automático, mismo mensaje que un pago manual.
    async notifyReceiptStatus(intakeId: string, groupId: string, voucherId: string): Promise<void> {
        try {
            const identityRes = await this.db.query(
                `SELECT d.matched_user_id AS user_id, i.phone, u.first_name
                 FROM whatsapp_receipt_intakes i
                 LEFT JOIN shadow_voucher_decisions d ON d.intake_id = i.id
                 LEFT JOIN users u ON u.id = d.matched_user_id
                 WHERE i.id = $1`,
                [intakeId],
            );
            if (identityRes.rows.length === 0) return;

            const { user_id: senderId, phone: senderPhone, first_name: senderFirstName } = identityRes.rows[0];
            if (!senderId || !senderPhone) return; // sin identidad clara, no hay a quién avisar

            const perUserRes = await this.db.query(
                `SELECT c.user_id,
                        SUM(va.amount) AS amount,
                        SUM(CASE WHEN c.status = 'paid' THEN c.fine_amount ELSE 0 END) AS fine_total
                 FROM voucher_allocations va
                 JOIN charges c ON c.id = va.charge_id
                 WHERE va.voucher_id = $1
                 GROUP BY c.user_id`,
                [voucherId],
            );
            if (perUserRes.rows.length === 0) return;

            const now = new Date();
            const currentPeriodKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

            for (const row of perUserRes.rows) {
                const userId = row.user_id as string;
                const isSender = userId === senderId;
                const paidAmount = roundCents(Number(row.amount));
                const fineClosedAmount = roundCents(Number(row.fine_total));

                let phone = senderPhone;
                let firstName = senderFirstName;
                if (!isSender) {
                    const dependentRes = await this.db.query('SELECT telefono, first_name FROM users WHERE id = $1', [userId]);
                    phone = dependentRes.rows[0]?.telefono;
                    firstName = dependentRes.rows[0]?.first_name;
                    if (!phone) continue; // dependiente sin teléfono propio registrado -- no hay a quién avisarle directo
                }

                const pendingRes = await this.db.query(
                    // paid_amount puede ser solo multa preservada de un reclamo de ahorro
                    // (ver fine_amount en settleMemberSavings) -- restar
                    // fine_amount evita reportar "pago completo" cuando en realidad sigue
                    // debiendo la base.
                    `SELECT COALESCE(SUM(amount - (COALESCE(paid_amount, 0) - COALESCE(fine_amount, 0))), 0) AS pending
                     FROM charges
                     WHERE user_id = $1 AND group_id = $2 AND status IN ('pending', 'partial') AND period <= $3`,
                    [userId, groupId, currentPeriodKey],
                );
                const pendingAmount = roundCents(Number(pendingRes.rows[0].pending));

                const subtype = pendingAmount > 0 ? 'receipt_registered_partial' : 'receipt_registered_full';
                const { text: baseText, delaySeconds } = this.humanization.getResponse(subtype, {
                    firstName: firstName || 'Usuario',
                    amount: paidAmount,
                    pendingAmount: pendingAmount > 0 ? pendingAmount : undefined,
                });

                let text = fineClosedAmount > 0
                    ? `${baseText} Además, tu multa de $${fineClosedAmount.toFixed(2)} quedó saldada.`
                    : baseText;
                if (!isSender) {
                    text = `${text} (Pagado por ${senderFirstName || 'un familiar'}.)`;
                }

                const logRes = await this.db.query(
                    `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, message, status, subtype, period)
                     VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', $6, $7) RETURNING id`,
                    [groupId, userId, firstName || null, phone, text, subtype, currentPeriodKey],
                );
                const logId = logRes.rows[0].id;

                this.notificationQueue.enqueue(phone, text, async (success, error) => {
                    try {
                        // $1 reusado en SET status = $1 y en CASE WHEN $1 = 'sent' le hacía
                        // deducir a Postgres dos tipos distintos para el mismo parámetro
                        // (varchar de la columna vs. text del literal comparado) y tiraba
                        // "inconsistent types deduced for parameter $1" -- por eso el
                        // booleano `success` va aparte, sin reusar el parámetro de texto.
                        await this.db.query(
                            `UPDATE notification_logs
                             SET status = $1, error = $2, sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END
                             WHERE id = $3`,
                            [success ? 'sent' : 'failed', error || null, logId, success],
                        );
                    } catch (err) {
                        this.logger.error(`No se pudo actualizar notification_logs ${logId}`, err as Error);
                    }
                }, { priority: 'high', delaySeconds: Math.min(45, delaySeconds) });
            }

            await this.db.query('UPDATE whatsapp_receipt_intakes SET notified_at = NOW() WHERE id = $1', [intakeId]);
        } catch (error) {
            this.logger.error(`notifyReceiptStatus falló para intake ${intakeId}`, error as Error);
        }
    }
}

