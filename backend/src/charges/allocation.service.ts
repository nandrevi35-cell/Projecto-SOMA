import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { roundCents } from './charges.service';
import {
    calculateDaysOverdue,
    calculateFineFromDays,
    checkOverdue,
    getFineConfig,
} from '../notifications/fine-utils';

export interface ChargeAllocation {
    chargeId: string;
    amount: number; // hacia el principal (charges.amount), lo que espera processBatchPayment
    fine: number;   // multa calculada en vivo -- ver nota sobre cuándo se registra, abajo
}

export interface AllocationResult {
    allocations: ChargeAllocation[];
    // Sobra del comprobante que no alcanzó para cubrir ningún cargo más (ej. pagó de más,
    // o ya no tiene cargos pendientes en este grupo). Nunca se inventa a qué aplicarlo.
    leftoverAmount: number;
    fullyCoveredChargeIds: string[];
    partiallyCoveredChargeId: string | null;
}

@Injectable()
export class AllocationService {
    constructor(private readonly db: DatabaseService) { }

    // Heurística "más antiguo primero": ordena los cargos pendientes/parciales del
    // miembro por due_date ascendente y aplica el monto del comprobante secuencialmente
    // hasta agotarlo -- no existía ninguna asignación automática antes de esto, era 100%
    // manual (checkboxes en MemberPaymentPanel). No decide NADA sobre a qué cargo de OTRO
    // usuario aplicar (ej. dependientes) -- eso es una decisión explícita de una fase
    // posterior, esto solo resuelve la asignación dentro de los cargos de un usuario.
    async buildAllocation(userId: string, groupId: string, amount: number, now: Date = new Date()): Promise<AllocationResult> {
        const groupRes = await this.db.query('SELECT modules_config FROM savings_groups WHERE id = $1', [groupId]);
        const moduleConfig = groupRes.rows[0]?.modules_config || {};

        const chargesRes = await this.db.query(
            `SELECT id, type, amount, paid_amount, due_date, status
             FROM charges
             WHERE user_id = $1 AND group_id = $2 AND status IN ('pending', 'partial')
             ORDER BY due_date ASC`,
            [userId, groupId],
        );

        let remaining = roundCents(amount);
        const allocations: ChargeAllocation[] = [];
        const fullyCoveredChargeIds: string[] = [];
        let partiallyCoveredChargeId: string | null = null;

        for (const charge of chargesRes.rows) {
            if (remaining <= 0.009) break; // resto microscópico de punto flotante, no un cargo más por cubrir

            const totalToPay = Number(charge.amount);
            const previouslyPaid = Number(charge.paid_amount || 0);
            const outstanding = roundCents(totalToPay - previouslyPaid);
            if (outstanding <= 0) continue;

            const applied = roundCents(Math.min(remaining, outstanding));
            const willFullyCover = applied >= outstanding - 0.005;

            // La multa recién se calcula (y se registra) si este pago deja el cargo
            // saldado -- mismo criterio que ya usa el resto del sistema (CLAUDE.md:
            // "fine_amount stored on a charge is only populated once a charge is
            // actually paid"); un pago parcial no "cristaliza" la multa todavía.
            let fine = 0;
            if (willFullyCover) {
                const config = getFineConfig(charge.type, moduleConfig);
                const overdue = checkOverdue(charge, now);
                if (overdue) {
                    const daysOverdue = calculateDaysOverdue(new Date(charge.due_date), now);
                    fine = roundCents(calculateFineFromDays(totalToPay, daysOverdue, config));
                }
            }

            allocations.push({ chargeId: charge.id, amount: applied, fine });

            if (willFullyCover) {
                fullyCoveredChargeIds.push(charge.id);
            } else {
                partiallyCoveredChargeId = charge.id;
            }

            remaining = roundCents(remaining - applied);
        }

        return {
            allocations,
            leftoverAmount: remaining,
            fullyCoveredChargeIds,
            partiallyCoveredChargeId,
        };
    }
}
