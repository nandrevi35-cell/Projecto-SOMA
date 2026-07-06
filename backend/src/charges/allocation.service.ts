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

export type AllocationStrategy = 'exact_match' | 'sequential_fill' | 'none';

export interface AllocationResult {
    allocations: ChargeAllocation[];
    // Sobra del comprobante que no alcanzó para cubrir ningún cargo más (ej. pagó de más,
    // o ya no tiene cargos pendientes en este grupo). Nunca se inventa a qué aplicarlo.
    leftoverAmount: number;
    fullyCoveredChargeIds: string[];
    partiallyCoveredChargeId: string | null;
    // Para que el modo sombra / la cola de revisión puedan mostrar por qué se decidió
    // así -- 'exact_match' es siempre preferible porque nunca deja un cargo en partial.
    strategy: AllocationStrategy;
}

interface OutstandingCharge {
    id: string;
    type: string;
    due_date: string;
    totalToPay: number;
    outstandingCents: number;
    overdue: boolean;
}

// Tope defensivo: la búsqueda de combinaciones exactas es 2^n. Un miembro real nunca
// debería tener más de un puñado de cargos pendientes a la vez (aporte/gestión/agasajo
// del período actual, y quizás alguno atrasado) -- si por algún motivo hay más de esto
// pendiente (mora acumulada de varios meses), se salta la búsqueda de combinaciones y
// se va directo al reparto secuencial, en vez de arriesgar una búsqueda costosa.
const MAX_CHARGES_FOR_EXACT_MATCH_SEARCH = 15;

@Injectable()
export class AllocationService {
    constructor(private readonly db: DatabaseService) { }

    // No existía ninguna asignación automática antes de esto, era 100% manual
    // (checkboxes en MemberPaymentPanel). No decide NADA sobre a qué cargo de OTRO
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

        const outstandingCharges: OutstandingCharge[] = chargesRes.rows
            .map((charge: any) => {
                const totalToPay = Number(charge.amount);
                const outstanding = roundCents(totalToPay - Number(charge.paid_amount || 0));
                return {
                    id: charge.id,
                    type: charge.type,
                    due_date: charge.due_date,
                    totalToPay,
                    outstandingCents: Math.round(outstanding * 100),
                    overdue: checkOverdue(charge, now),
                };
            })
            .filter((c) => c.outstandingCents > 0);

        const targetCents = Math.round(roundCents(amount) * 100);

        // Estrategia preferida: si el monto del comprobante coincide EXACTO con la suma
        // de uno o varios cargos pendientes, cubrirlos completos -- esto es lo que evita
        // el caso descrito (un gestión viejo chico "comiéndose" parte de un aporte
        // pagado exacto y dejándolo en partial, generando una multa espuria). Un pago
        // parcial nunca es preferible a uno exacto si existe la combinación.
        if (outstandingCharges.length > 0 && outstandingCharges.length <= MAX_CHARGES_FOR_EXACT_MATCH_SEARCH) {
            const exactSubset = findBestExactSubset(outstandingCharges, targetCents);
            if (exactSubset) {
                const allocations = exactSubset.map((charge) =>
                    this.toFullyCoveredAllocation(charge, moduleConfig, now),
                );
                return {
                    allocations,
                    leftoverAmount: 0,
                    fullyCoveredChargeIds: exactSubset.map((c) => c.id),
                    partiallyCoveredChargeId: null,
                    strategy: 'exact_match',
                };
            }
        }

        // Sin combinación exacta: repartir secuencialmente del cargo más antiguo al más
        // nuevo (ya vencidos primero, por construcción del ORDER BY due_date ASC) hasta
        // agotar el monto, dejando como mucho un cargo en partial (el de corte).
        let remainingCents = targetCents;
        const allocations: ChargeAllocation[] = [];
        const fullyCoveredChargeIds: string[] = [];
        let partiallyCoveredChargeId: string | null = null;

        for (const charge of outstandingCharges) {
            if (remainingCents <= 0) break;

            const appliedCents = Math.min(remainingCents, charge.outstandingCents);
            const willFullyCover = appliedCents >= charge.outstandingCents;

            const fine = willFullyCover ? this.computeLiveFine(charge, moduleConfig, now) : 0;
            allocations.push({ chargeId: charge.id, amount: roundCents(appliedCents / 100), fine });

            if (willFullyCover) {
                fullyCoveredChargeIds.push(charge.id);
            } else {
                partiallyCoveredChargeId = charge.id;
            }

            remainingCents -= appliedCents;
        }

        return {
            allocations,
            leftoverAmount: roundCents(remainingCents / 100),
            fullyCoveredChargeIds,
            partiallyCoveredChargeId,
            strategy: allocations.length > 0 ? 'sequential_fill' : 'none',
        };
    }

    private toFullyCoveredAllocation(charge: OutstandingCharge, moduleConfig: any, now: Date): ChargeAllocation {
        return {
            chargeId: charge.id,
            amount: roundCents(charge.outstandingCents / 100),
            fine: this.computeLiveFine(charge, moduleConfig, now),
        };
    }

    // La multa recién se calcula (y se registra) si el pago deja el cargo saldado --
    // mismo criterio que ya usa el resto del sistema (CLAUDE.md: "fine_amount stored on
    // a charge is only populated once a charge is actually paid"); solo se llama a esto
    // para cargos que SÍ quedan completamente cubiertos.
    private computeLiveFine(charge: OutstandingCharge, moduleConfig: any, now: Date): number {
        if (!charge.overdue) return 0;
        const config = getFineConfig(charge.type, moduleConfig);
        const daysOverdue = calculateDaysOverdue(new Date(charge.due_date), now);
        return roundCents(calculateFineFromDays(charge.totalToPay, daysOverdue, config));
    }
}

// Backtracking simple sobre los cargos pendientes (ya ordenados por due_date ascendente)
// buscando un subconjunto cuya suma en centavos sea exactamente el monto del
// comprobante. Con pocos cargos pendientes (el caso normal) es prácticamente
// instantáneo. Si hay más de una combinación posible, se prefiere la que: (1) cubre más
// cargos ya vencidos (protege primero lo que ya genera o va a generar multa), (2) cubre
// más cargos en total, (3) tiene la fecha de vencimiento promedio más antigua.
function findBestExactSubset(charges: OutstandingCharge[], targetCents: number): OutstandingCharge[] | null {
    if (targetCents <= 0) return null;

    const solutions: OutstandingCharge[][] = [];

    function backtrack(index: number, remaining: number, current: OutstandingCharge[]) {
        if (remaining === 0 && current.length > 0) {
            solutions.push([...current]);
            return;
        }
        if (index >= charges.length || remaining < 0) return;

        current.push(charges[index]);
        backtrack(index + 1, remaining - charges[index].outstandingCents, current);
        current.pop();

        backtrack(index + 1, remaining, current);
    }

    backtrack(0, targetCents, []);
    if (solutions.length === 0) return null;

    solutions.sort((a, b) => {
        const overdueA = a.filter((c) => c.overdue).length;
        const overdueB = b.filter((c) => c.overdue).length;
        if (overdueA !== overdueB) return overdueB - overdueA;

        if (a.length !== b.length) return b.length - a.length;

        const avgDateA = a.reduce((sum, c) => sum + new Date(c.due_date).getTime(), 0) / a.length;
        const avgDateB = b.reduce((sum, c) => sum + new Date(c.due_date).getTime(), 0) / b.length;
        return avgDateA - avgDateB;
    });

    return solutions[0];
}
