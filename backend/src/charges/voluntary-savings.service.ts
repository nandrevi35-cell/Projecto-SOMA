import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { roundMoney } from '../common/money';
import { ecuadorEndOfDayUTC } from '../notifications/fine-utils';
import { AllocationService } from './allocation.service';
import { ChargesService } from './charges.service';
import { VOLUNTARY_MIN_SURPLUS, voluntarySavingsPeriod } from './voluntary-savings';

export interface VoluntarySavingsInput {
    userId: string;
    /** Lo que trae el comprobante completo. */
    amount: number;
    /** Día del pago (multas y período se miden con él, hora de Ecuador). */
    paidAt: Date;
    notes?: string;
    transactionId?: string;
    bankName?: string;
    originName?: string;
    originAccount?: string;
    destinationName?: string;
    destinationAccount?: string;
    receiptDate?: string;
    intakeId?: string;
    autoApplied?: boolean;
}

type GroupRow = { cycle_year: number; modules_config: Record<string, unknown> | null };

/**
 * Ahorro voluntario de diciembre (docs/ahorro-voluntario-diciembre.md).
 *
 * Un comprobante que cubre todo lo que el socio debe y sobra al menos $1, en diciembre de un grupo
 * «Sin cuota en diciembre», se registra así: cada cargo pendiente completo (con su multa viva) y lo
 * que sobra como un cargo `fee` de diciembre con `voluntary = true`, creado y pagado en la misma
 * transacción (un segundo envío suma al mismo cargo). Suma al ahorro y se devuelve en el cierre,
 * nunca genera multa y no pesa en el reparto del interés. Al socio no se le explica nada de eso:
 * recibe la confirmación de pago de siempre.
 */
@Injectable()
export class VoluntarySavingsService {
    constructor(
        private readonly db: DatabaseService,
        private readonly allocation: AllocationService,
        private readonly charges: ChargesService,
    ) { }

    /** ¿El grupo recibe ahorro voluntario en esa fecha? (sin tocar cargos). */
    async acceptsOn(groupId: string, date: Date): Promise<boolean> {
        const res = await this.db.query('SELECT cycle_year, modules_config FROM savings_groups WHERE id = $1', [groupId]);
        const group = res.rows[0] as GroupRow | undefined;
        return !!group && voluntarySavingsPeriod(group, date) !== null;
    }

    /** Lo mismo que `registerWithClient`, en su propia transacción (el botón de Revisar Pagos). */
    async register(groupId: string, input: VoluntarySavingsInput) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const result = await this.registerWithClient(client, groupId, input);
            await client.query('COMMIT');
            return result;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async registerWithClient(client: PoolClient, groupId: string, input: VoluntarySavingsInput) {
        const amount = roundMoney(input.amount);
        if (!(amount > 0)) throw new BadRequestException('El monto debe ser mayor que cero');
        if (Number.isNaN(input.paidAt.getTime())) throw new BadRequestException('Fecha del pago inválida');

        const groupRes = await client.query('SELECT cycle_year, modules_config FROM savings_groups WHERE id = $1 FOR SHARE', [groupId]);
        const group = groupRes.rows[0] as GroupRow | undefined;
        if (!group) throw new BadRequestException('Grupo no encontrado');
        const period = voluntarySavingsPeriod(group, input.paidAt);
        if (!period) {
            throw new BadRequestException('Este grupo solo recibe ahorro voluntario en diciembre de su año, cuando no cobra la cuota de diciembre');
        }
        // Con el cierre aprobado, las entregas ya están fijadas: un ahorro nuevo no se devolvería.
        const frozen = await client.query(`SELECT 1 FROM annual_closeouts WHERE group_id = $1 AND status = 'frozen' LIMIT 1`, [groupId]);
        if (frozen.rows.length) {
            throw new BadRequestException('El cierre del año ya está aprobado: un ahorro nuevo no se devolvería. Aplica el pago solo a lo que el socio debe.');
        }

        const member = await client.query('SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2 FOR SHARE', [groupId, input.userId]);
        const status = (member.rows[0] as { status?: string } | undefined)?.status;
        if (!status) throw new BadRequestException('El socio no pertenece a este grupo');
        if (status !== 'active') throw new BadRequestException('Un socio suspendido o liquidado no puede sumar ahorro voluntario');

        if (input.intakeId) {
            const intake = await client.query(
                'SELECT id FROM whatsapp_receipt_intakes WHERE id = $1 AND voucher_id IS NULL AND dismissed_at IS NULL FOR UPDATE',
                [input.intakeId],
            );
            if (!intake.rows.length) throw new ConflictException('Este comprobante ya fue resuelto o descartado');
        }

        // Mismo candado que cualquier pago automático o manual del socio, y el de las bolsas de
        // capital (2027+): este dinero entra a su bolsa de cuota.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.userId]);
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`capital:${groupId}`]);

        const regular = await client.query(
            `SELECT 1 FROM charges WHERE group_id = $1 AND user_id = $2 AND period = $3 AND type = 'fee' AND NOT voluntary`,
            [groupId, input.userId, period],
        );
        if (regular.rows.length) throw new ConflictException('El socio ya tiene una cuota de diciembre: el pago se aplica a ella');

        const settlement = await this.allocation.buildFullSettlement(input.userId, groupId, amount, input.paidAt, client);
        if (!settlement) throw new BadRequestException('El comprobante no alcanza para todo lo que el socio debe: aplícalo a sus cargos');
        const surplus = roundMoney(settlement.surplus);
        if (surplus < VOLUNTARY_MIN_SURPLUS) {
            throw new BadRequestException(`Después de cubrir lo que debe sobran $${surplus.toFixed(2)}: el ahorro de diciembre necesita al menos $${VOLUNTARY_MIN_SURPLUS.toFixed(2)}`);
        }

        // Vence el último día del año: se paga al crearse, así que nunca está atrasado (ni multa,
        // ni «mes con atraso»). `due_date` es timestamp sin zona: se inserta un Date.
        const year = Number(period.slice(0, 4));
        const chargeRes = await client.query(
            `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status, notes, voluntary)
             VALUES ($1, $2, 'fee', $3, $4, $5, 'pending', 'Ahorro voluntario de diciembre', true)
             ON CONFLICT (group_id, user_id, period, type)
             DO UPDATE SET amount = charges.amount + EXCLUDED.amount,
                           status = CASE WHEN COALESCE(charges.paid_amount, 0) > 0 THEN 'partial' ELSE 'pending' END,
                           updated_at = NOW()
             WHERE charges.voluntary
             RETURNING id`,
            [groupId, input.userId, surplus.toFixed(2), ecuadorEndOfDayUTC(year, 11, 31), period],
        );
        const chargeId = (chargeRes.rows[0] as { id: string } | undefined)?.id;
        if (!chargeId) throw new ConflictException('El socio ya tiene una cuota de diciembre: el pago se aplica a ella');

        const { voucherId } = await this.charges.applyVoucherWithClient(client, {
            charges: [...settlement.allocations.map((a) => ({ id: a.chargeId, amount: a.amount, fine: a.fine })), { id: chargeId, amount: surplus }],
            notes: input.notes?.trim() || JSON.stringify({ method: input.autoApplied ? 'auto_apply_voluntary_savings' : 'voluntary_savings', recordedAt: new Date().toISOString() }),
            paidAt: input.paidAt.toISOString(),
            groupId,
            transactionId: input.transactionId?.trim() || undefined,
            bankName: input.bankName?.trim() || undefined,
            originName: input.originName,
            originAccount: input.originAccount,
            destinationName: input.destinationName,
            destinationAccount: input.destinationAccount,
            receiptDate: input.receiptDate,
            intakeId: input.intakeId,
            autoApplied: input.autoApplied,
        });
        return { voucherId, chargeId, surplus, settled: settlement.allocations.length };
    }
}
