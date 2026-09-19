import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { roundCents } from './charges.service';
import { calculateDaysOverdue, calculateFineFromDays, checkOverdue, computeFineBase, ecuadorPeriodKey, ecuadorYMD, getFineConfig } from '../notifications/fine-utils';

export interface ChargeAllocation {
    chargeId: string;
    // Total aplicado al cargo: principal + multa. ChargesService distingue ambos
    // mediante `fine`, para no registrar una multa como si fuera principal.
    amount: number;
    fine: number;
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

// Igual que ChargeAllocation pero con el dueño real de cada cargo -- solo lo produce
// buildAllocationForCandidates(), nunca buildAllocation() (que siempre trabaja sobre un
// único userId ya conocido de antemano por quien llama).
export interface MultiUserChargeAllocation extends ChargeAllocation {
    userId: string;
}

export interface MultiUserAllocationResult {
    allocations: MultiUserChargeAllocation[];
    leftoverAmount: number;
    fullyCoveredChargeIds: string[];
    // Nunca deja un cargo en partial entre distintos usuarios (ver buildAllocationForCandidates).
    partiallyCoveredChargeId: null;
    strategy: 'exact_match' | 'none';
}

function periodKeyOf(dateLike: string | Date): string {
    if (typeof dateLike === 'string') return dateLike.slice(0, 7);
    const { y, m } = ecuadorYMD(dateLike);
    return `${y}-${String(m + 1).padStart(2, '0')}`;
}

interface OutstandingCharge {
    id: string;
    userId: string;
    type: string;
    due_date: string;
    baseOutstandingCents: number;
    fineOutstandingCents: number;
    totalOutstandingCents: number;
    overdue: boolean;
}

// Tope defensivo: la búsqueda de combinaciones exactas es 2^n sobre los CANDIDATOS
// (vencidos o del período actual, ver más abajo) -- no sobre el total de cargos
// pendientes. Un grupo genera cargos de varios meses por adelantado (visto en
// producción: un miembro con 16 cargos pendientes por futuros períodos), así que
// filtrar candidatos primero es lo que mantiene esto acotado, este tope es solo una
// defensa adicional por si el filtro de período no alcanzara a acotar lo suficiente.
const MAX_CHARGES_FOR_EXACT_MATCH_SEARCH = 20;

@Injectable()
export class AllocationService {
    constructor(private readonly db: DatabaseService) { }

    // No existía ninguna asignación automática antes de esto, era 100% manual
    // (checkboxes en MemberPaymentPanel). No decide NADA sobre a qué cargo de OTRO
    // usuario aplicar (ej. dependientes) -- eso es una decisión explícita de una fase
    // posterior, esto solo resuelve la asignación dentro de los cargos de un usuario.
    //
    // `client` opcional: si quien llama ya abrió una transacción propia (ej.
    // AutoApplyService, que toma un advisory lock por usuario ANTES de decidir la
    // asignación, para que un 2do comprobante casi simultáneo del mismo usuario espere
    // y lea cargos ya actualizados), se puede pasar ese mismo client para que esta
    // lectura participe de esa transacción en vez de usar el pool compartido. Default
    // sin cambios: si no se pasa nada, se comporta exactamente igual que antes.
    async buildAllocation(userId: string, groupId: string, amount: number, now: Date = new Date(), client?: PoolClient): Promise<AllocationResult> {
        const runner = client ?? this.db;

        const chargesRes = await runner.query(
            `SELECT c.id, c.type, c.amount, c.paid_amount, c.fine_amount, c.due_date, c.status,
                    c.loan_id, l.amount AS loan_amount, l.interest_rate AS loan_interest_rate
             FROM charges c
             LEFT JOIN loans l ON l.id = c.loan_id
             WHERE user_id = $1 AND group_id = $2 AND status IN ('pending', 'partial')
             ORDER BY due_date ASC`,
            [userId, groupId],
        );

        const groupConfig = await this.groupConfig(runner, groupId);
        const outstandingCharges = chargesRes.rows
            .map((charge: any) => this.toOutstandingCharge(charge, userId, groupConfig, now))
            .filter((c) => c.totalOutstandingCents > 0);

        const targetCents = Math.round(roundCents(amount) * 100);

        // Candidatos para la búsqueda de combinación exacta: solo vencidos o del período
        // actual. Un cargo generado para dentro de varios meses (los grupos generan
        // cargos por adelantado) no es algo que un socio esté pagando hoy -- incluirlo
        // en la búsqueda solo diluye las combinaciones reales y, sin este filtro, un
        // miembro con muchos meses generados por adelantado haría que la búsqueda se
        // saltara entera por superar MAX_CHARGES_FOR_EXACT_MATCH_SEARCH (bug real
        // encontrado en producción: 16 cargos pendientes por meses futuros).
        const currentPeriodKey = ecuadorPeriodKey(now);
        const exactMatchCandidates = outstandingCharges.filter((c) => periodKeyOf(c.due_date) <= currentPeriodKey);

        // Primero se respeta un pago que calza solo con bases. Así, pagar $20 de una
        // cuota vencida NO cobra una multa que el socio no incluyó en la transferencia.
        // Si no hay ese match, se busca base+multa: $23 sí equivale a $20+$2.50+$0.50.
        // Estrategia preferida: si el monto del comprobante coincide EXACTO con la suma
        // de uno o varios cargos pendientes, cubrirlos completos -- esto es lo que evita
        // el caso descrito (un gestión viejo chico "comiéndose" parte de un aporte
        // pagado exacto y dejándolo en partial, generando una multa espuria). Un pago
        // parcial nunca es preferible a uno exacto si existe la combinación.
        if (exactMatchCandidates.length > 0 && exactMatchCandidates.length <= MAX_CHARGES_FOR_EXACT_MATCH_SEARCH) {
            const baseSubset = findBestExactSubset(exactMatchCandidates, targetCents, 'base');
            if (baseSubset) {
                const allocations = baseSubset.map((charge) => this.toFullyCoveredAllocation(charge, false));
                return {
                    allocations,
                    leftoverAmount: 0,
                    fullyCoveredChargeIds: baseSubset.map((c) => c.id),
                    partiallyCoveredChargeId: null,
                    strategy: 'exact_match',
                };
            }
            const totalSubset = findBestExactSubset(exactMatchCandidates, targetCents, 'total');
            if (totalSubset) {
                const allocations = totalSubset.map((charge) => this.toFullyCoveredAllocation(charge, true));
                return { allocations, leftoverAmount: 0, fullyCoveredChargeIds: totalSubset.map((c) => c.id), partiallyCoveredChargeId: null, strategy: 'exact_match' };
            }
        }

        // Sin combinación exacta: repartir secuencialmente del cargo más antiguo al más
        // nuevo (ya vencidos primero, por construcción del ORDER BY due_date ASC) hasta
        // agotar el monto, dejando como mucho un cargo en partial (el de corte).
        let remainingCents = targetCents;
        const allocations: ChargeAllocation[] = [];
        const fullyCoveredChargeIds: string[] = [];
        let partiallyCoveredChargeId: string | null = null;

        // Un comprobante sin match exacto jamás anticipa meses futuros. El reparto es
        // solo una propuesta para revisión; el gate automático exige match exacto.
        for (const charge of exactMatchCandidates) {
            if (remainingCents <= 0) break;

            const appliedCents = Math.min(remainingCents, charge.baseOutstandingCents);
            const willFullyCover = appliedCents >= charge.baseOutstandingCents;

            allocations.push({ chargeId: charge.id, amount: roundCents(appliedCents / 100), fine: 0 });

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

    // Variante para cuando el remitente del comprobante puede estar pagando también la
    // cuota de otro miembro a su cargo (ej. cabeza de familia que paga la suya + la de
    // un dependiente en un solo comprobante, ver group_members.family_head_id /
    // PhoneResolutionService.dependentUserIds). Junta los cargos pendientes de TODOS
    // los userIds recibidos en un solo pool y busca ahí una combinación exacta.
    //
    // A propósito NO tiene fallback a sequential_fill entre distintos usuarios: repartir
    // un monto parcial entre dos personas sin que ninguna lo haya confirmado es más
    // riesgoso que simplemente escalar a un administrador (mismo criterio que ya usa
    // AutoApplyService: solo se actúa solo sin revisión humana ante un hecho verificable
    // como una suma exacta, nunca ante un criterio de reparto).
    // `typeFilterByUser` (opcional): si un texto de WhatsApp mencionó de qué TIPO es
    // la parte de un dependiente ("el préstamo es de Ismael"), restringe qué cargos de
    // ESA persona entran al pool de búsqueda a solo esos tipos -- para el resto de los
    // usuarios (sin entrada en el mapa) no cambia nada, siguen entrando todos sus
    // tipos. Nunca decide sola: sigue exigiendo una suma exacta como cualquier otra
    // combinación, esto solo acota qué combinación probar primero.
    async buildAllocationForCandidates(
        userIds: string[], groupId: string, amount: number, now: Date = new Date(), client?: PoolClient,
        typeFilterByUser?: Record<string, string[]>,
    ): Promise<MultiUserAllocationResult> {
        const runner = client ?? this.db;

        const chargesRes = await runner.query(
            `SELECT c.id, c.user_id, c.type, c.amount, c.paid_amount, c.fine_amount, c.due_date, c.status,
                    c.loan_id, l.amount AS loan_amount, l.interest_rate AS loan_interest_rate
             FROM charges c
             LEFT JOIN loans l ON l.id = c.loan_id
             WHERE user_id = ANY($1::uuid[]) AND group_id = $2 AND status IN ('pending', 'partial')
             ORDER BY due_date ASC`,
            [userIds, groupId],
        );

        const groupConfig = await this.groupConfig(runner, groupId);
        const outstandingCharges = chargesRes.rows
            .map((charge: any) => this.toOutstandingCharge(charge, charge.user_id, groupConfig, now))
            .filter((c) => c.totalOutstandingCents > 0)
            .filter((c) => {
                const allowedTypes = typeFilterByUser?.[c.userId];
                return !allowedTypes || allowedTypes.length === 0 || allowedTypes.includes(c.type);
            });

        const targetCents = Math.round(roundCents(amount) * 100);
        const currentPeriodKey = ecuadorPeriodKey(now);
        const exactMatchCandidates = outstandingCharges.filter((c) => periodKeyOf(c.due_date) <= currentPeriodKey);

        if (
            targetCents > 0 &&
            exactMatchCandidates.length > 0 &&
            exactMatchCandidates.length <= MAX_CHARGES_FOR_EXACT_MATCH_SEARCH
        ) {
            const baseSubset = findBestExactSubset(exactMatchCandidates, targetCents, 'base');
            const exactSubset = baseSubset || findBestExactSubset(exactMatchCandidates, targetCents, 'total');
            if (exactSubset) {
                const includeFine = !baseSubset;
                // fine: 0 -- mismo motivo que toFullyCoveredAllocation: el objetivo de
                // la búsqueda exacta es siempre la base sola, la multa nunca fue parte
                // del comprobante aunque el cargo quede 'paid'.
                const allocations: MultiUserChargeAllocation[] = exactSubset.map((charge) => ({
                    userId: charge.userId,
                    ...this.toFullyCoveredAllocation(charge, includeFine),
                }));
                return {
                    allocations,
                    leftoverAmount: 0,
                    fullyCoveredChargeIds: exactSubset.map((c) => c.id),
                    partiallyCoveredChargeId: null,
                    strategy: 'exact_match',
                };
            }
        }

        return {
            allocations: [],
            leftoverAmount: roundCents(amount),
            fullyCoveredChargeIds: [],
            partiallyCoveredChargeId: null,
            strategy: 'none',
        };
    }

    // Cuando un texto de WhatsApp trae montos explícitos por persona ("20.50 son
    // míos, 20.50 de Ismael"), es una señal más fuerte que la combinación numérica a
    // ciegas de buildAllocationForCandidates -- pero igual de exigente: cada monto
    // declarado debe calzar EXACTO contra los cargos de esa persona por sí solo (se
    // reusa buildAllocation, sin tocarla). Si cualquiera de las partes no calza
    // exacto, se descarta el intento COMPLETO -- nunca se aplica "la mitad que sí dio".
    async buildAllocationFromExplicitAmounts(
        hints: { userId: string; amount: number }[], groupId: string, now: Date = new Date(), client?: PoolClient,
    ): Promise<MultiUserAllocationResult> {
        const allocations: MultiUserChargeAllocation[] = [];
        const fullyCoveredChargeIds: string[] = [];

        for (const hint of hints) {
            const result = await this.buildAllocation(hint.userId, groupId, hint.amount, now, client);
            if (result.strategy !== 'exact_match') {
                return { allocations: [], leftoverAmount: roundCents(hints.reduce((s, h) => s + h.amount, 0)), fullyCoveredChargeIds: [], partiallyCoveredChargeId: null, strategy: 'none' };
            }
            for (const a of result.allocations) {
                allocations.push({ ...a, userId: hint.userId });
            }
            fullyCoveredChargeIds.push(...result.fullyCoveredChargeIds);
        }

        return { allocations, leftoverAmount: 0, fullyCoveredChargeIds, partiallyCoveredChargeId: null, strategy: 'exact_match' };
    }

    private async groupConfig(runner: { query: Function }, groupId: string): Promise<any> {
        const res = await runner.query('SELECT modules_config FROM savings_groups WHERE id = $1', [groupId]);
        return res.rows[0]?.modules_config || {};
    }

    private toOutstandingCharge(charge: any, userId: string, groupConfig: any, now: Date): OutstandingCharge {
        const trueBasePaid = Number(charge.paid_amount || 0) - Number(charge.fine_amount || 0);
        const baseOutstanding = roundCents(Math.max(0, Number(charge.amount) - trueBasePaid));
        let fineOutstanding = 0;
        if (baseOutstanding > 0 && checkOverdue({ type: charge.type, status: charge.status, due_date: charge.due_date }, now)) {
            const config = getFineConfig(charge.type, groupConfig);
            const loan = charge.loan_amount == null ? null : { amount: charge.loan_amount, interest_rate: charge.loan_interest_rate };
            const fine = calculateFineFromDays(computeFineBase(charge, loan), calculateDaysOverdue(new Date(charge.due_date), now), config);
            fineOutstanding = roundCents(Math.max(0, fine - Number(charge.fine_amount || 0)));
        }
        return {
            id: charge.id, userId, type: charge.type, due_date: charge.due_date,
            baseOutstandingCents: Math.round(baseOutstanding * 100),
            fineOutstandingCents: Math.round(fineOutstanding * 100),
            totalOutstandingCents: Math.round((baseOutstanding + fineOutstanding) * 100),
            overdue: checkOverdue({ type: charge.type, status: charge.status, due_date: charge.due_date }, now),
        };
    }

    // `includeFine` solo se usa cuando el comprobante calzó contra base+multa. Nunca
    // se inventa una multa en un pago que calzó exactamente con la base.
    // es SOLO la base del cargo (amount - paid base), la búsqueda de combinación exacta
    // (findBestExactSubset) nunca incluye la multa en el objetivo, así que por más que
    // el cargo quede en 'paid' acá, ese dinero extra de la multa nunca entró en el
    // comprobante. Antes esto llamaba a computeLiveFine() y escribía la multa VIVA en
    // ese instante como si se hubiera cobrado -- charges.fine_amount / voucher_
    // allocations.fine_amount quedaban con un monto que el socio nunca pagó, y
    // notifyReceiptStatus (charges.service.ts) terminaba mandando "tu multa de $X
    // quedó saldada" cuando en realidad la multa solo fue perdonada en silencio al
    // cerrar la base. Caso real: María Figueroa pagó $108.33 (capital + interés, base
    // exacta) y quedó registrado como si además hubiera pagado $12.50 de multa.
    // Si el pago SÍ incluye la multa (ej. un socio transfiere base+multa a propósito),
    // eso pasa por MemberPaymentPanel como allocation manual, no por acá -- ver el
    // cálculo de `fine` en el submit del panel, que sí compara lo asignado contra la
    // base pendiente antes de reportarla como cobrada.
    private toFullyCoveredAllocation(charge: OutstandingCharge, includeFine: boolean): ChargeAllocation {
        const base = roundCents(charge.baseOutstandingCents / 100);
        const fine = includeFine ? roundCents(charge.fineOutstandingCents / 100) : 0;
        return {
            chargeId: charge.id,
            amount: roundCents(base + fine),
            fine,
        };
    }
}

// Backtracking simple sobre los cargos pendientes (ya ordenados por due_date ascendente)
// buscando un subconjunto cuya suma en centavos sea exactamente el monto del
// comprobante. Con pocos cargos pendientes (el caso normal) es prácticamente
// instantáneo. Si hay más de una combinación posible, se prefiere la que: (1) cubre más
// cargos ya vencidos (protege primero lo que ya genera o va a generar multa), (2) cubre
// más cargos en total, (3) tiene la fecha de vencimiento promedio más antigua.
function findBestExactSubset(
    charges: OutstandingCharge[], targetCents: number, component: 'base' | 'total',
): OutstandingCharge[] | null {
    if (targetCents <= 0) return null;

    const solutions: OutstandingCharge[][] = [];

    function backtrack(index: number, remaining: number, current: OutstandingCharge[]) {
        if (remaining === 0 && current.length > 0) {
            solutions.push([...current]);
            return;
        }
        if (index >= charges.length || remaining < 0) return;

        const value = component === 'base'
            ? charges[index].baseOutstandingCents
            : charges[index].totalOutstandingCents;
        current.push(charges[index]);
        backtrack(index + 1, remaining - value, current);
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
