import { AllocationService, AllocationResult, MultiUserAllocationResult } from '../charges/allocation.service';
import type { PoolClient } from 'pg';
import { roundCents } from '../charges/charges.service';
import { DependentMatch } from './phone-resolution.service';
import { findMentionedDependents } from './dependent-mention';
import { parsePaymentTextHints } from './payment-text-hints';

export interface MultiUserAllocationOutcome {
    allocationResult: AllocationResult;
    candidateUserIds: string[];
    typeFilterByUser?: Record<string, string[]>;
    familyResidualDependentIds?: string[];
}

// Prioridad familiar explícita: primero se cubren TODOS los cargos vigentes del
// remitente (nunca sus meses futuros); solo el excedente se intenta encajar en
// cargos vigentes de dependientes formalmente vinculados. Si la porción familiar
// admite varias distribuciones, no autoriza autoaplicación.
export async function buildFamilyResidualAllocation(
    allocation: AllocationService,
    senderUserId: string,
    dependentUserIds: string[],
    groupId: string,
    amount: number,
    now: Date = new Date(),
    client?: PoolClient,
): Promise<MultiUserAllocationResult> {
    const none = (): MultiUserAllocationResult => ({
        allocations: [], leftoverAmount: roundCents(amount), fullyCoveredChargeIds: [],
        partiallyCoveredChargeId: null, strategy: 'none',
    });
    if (dependentUserIds.length === 0) return none();
    const own = await allocation.buildAllocation(senderUserId, groupId, amount, now, client);
    if (own.leftoverAmount <= 0.005 || own.partiallyCoveredChargeId) return none();
    const family = await allocation.buildAllocationForCandidates(
        dependentUserIds, groupId, own.leftoverAmount, now, client,
    );
    if (family.strategy !== 'exact_match' || family.ambiguousExactMatch) return none();
    return {
        allocations: [
            ...own.allocations.map((item) => ({ ...item, userId: senderUserId })),
            ...family.allocations,
        ],
        leftoverAmount: 0,
        fullyCoveredChargeIds: [...own.fullyCoveredChargeIds, ...family.fullyCoveredChargeIds],
        partiallyCoveredChargeId: null,
        strategy: 'exact_match',
        ambiguousExactMatch: false,
    };
}

// Se llama cuando el pago propio del remitente NO calzó exacto y tiene dependientes a
// su cargo (group_members.family_head_id) -- prueba, en orden de confianza
// decreciente, hasta que una capa produzca una combinación EXACTA; la primera que
// funcione gana. Ninguna capa mueve dinero sin una suma exacta verificada -- el texto
// solo acota qué combinación probar, nunca decide solo (ver
// AllocationService.buildAllocationForCandidates/buildAllocationFromExplicitAmounts).
//
//   1. Split explícito por monto: "20.50 son míos, 20.50 de Ismael".
//   2. Filtro por tipo de cargo mencionado: "el préstamo es de Ismael".
//   3. Nombre de dependiente mencionado (o, si el texto no menciona a nadie, TODOS
//      los dependientes a la vez -- comportamiento ya existente antes de este texto).
//
// Usado tanto por ShadowModeService.processIntake (flujo automático) como por
// ReceiptReviewService.retryAutoApply (reprocesamiento manual/disparado por un
// mensaje de texto de seguimiento) -- mismo criterio en los dos lugares.
export async function resolveMultiUserAllocation(
    allocation: AllocationService,
    senderUserId: string,
    groupId: string,
    amount: number,
    dependents: DependentMatch[],
    contextText: string,
    formalDependentUserIds: string[] = [],
    ownAllocation?: AllocationResult,
    now:Date=new Date(),
): Promise<MultiUserAllocationOutcome> {
    const hints = parsePaymentTextHints(contextText, senderUserId, dependents);

    const amountHints = hints.filter((h) => h.amount !== undefined);
    if (amountHints.length > 0) {
        const amountByOwner = new Map<string, number>();
        for (const h of amountHints) {
            amountByOwner.set(h.ownerUserId, roundCents((amountByOwner.get(h.ownerUserId) || 0) + h.amount!));
        }
        // Solo confía en el split si los montos declarados suman EXACTO el total del
        // comprobante -- si alguien mencionó un monto pero se olvidó de otra parte, o
        // el texto es contradictorio, no vale la pena intentarlo con datos incompletos.
        const sum = roundCents([...amountByOwner.values()].reduce((s, v) => s + v, 0));
        if (Math.abs(sum - roundCents(amount)) < 0.005) {
            const explicitHints = [...amountByOwner.entries()].map(([userId, hintAmount]) => ({ userId, amount: hintAmount }));
            const explicitResult = await allocation.buildAllocationFromExplicitAmounts(explicitHints, groupId,now);
            if (explicitResult.strategy === 'exact_match') {
                return { allocationResult: explicitResult, candidateUserIds: [...amountByOwner.keys()] };
            }
        }
    }

    const typeHints = hints.filter((h) => h.amount === undefined && h.chargeTypes.length > 0);
    if (typeHints.length > 0) {
        const typeFilterByUser: Record<string, string[]> = {};
        for (const h of typeHints) {
            typeFilterByUser[h.ownerUserId] = [...(typeFilterByUser[h.ownerUserId] || []), ...h.chargeTypes];
        }
        const dependentIdsWithTypeHint = Object.keys(typeFilterByUser).filter((id) => id !== senderUserId);
        if (dependentIdsWithTypeHint.length > 0) {
            const candidateUserIds = [senderUserId, ...dependentIdsWithTypeHint];
            const typeResult = await allocation.buildAllocationForCandidates(
                candidateUserIds, groupId, amount, now, undefined, typeFilterByUser,
            );
            if (typeResult.strategy === 'exact_match') {
                return { allocationResult: typeResult, candidateUserIds, typeFilterByUser };
            }
        }
    }

    const mentioned = findMentionedDependents(contextText, dependents);
    // Sin una mención de otra persona y con un sobrante propio, la inferencia
    // natural es saldo familiar actual, no anticipo personal. Solo vínculos
    // formales; los teléfonos compartidos por sí solos no bastan.
    if (mentioned.length === 0) {
        if (formalDependentUserIds.length > 0) {
            const familyResidual = await buildFamilyResidualAllocation(
                allocation, senderUserId, formalDependentUserIds, groupId, amount,now,
            );
            if (familyResidual.strategy === 'exact_match') {
                return {
                    allocationResult: familyResidual,
                    candidateUserIds: [senderUserId, ...formalDependentUserIds],
                    familyResidualDependentIds: formalDependentUserIds,
                };
            }
        }
        // Si el excedente no encaja de forma única, o solo comparten teléfono,
        // NO escoger otra combinación que sacrifique cargos vigentes del líder.
        return {
            allocationResult: ownAllocation ?? await allocation.buildAllocation(senderUserId, groupId, amount,now),
            candidateUserIds: [senderUserId],
        };
    }
    const dependentUserIds = (mentioned.length > 0 ? mentioned : dependents).map((d) => d.userId);
    const candidateUserIds = [senderUserId, ...dependentUserIds];
    const fallbackResult = await allocation.buildAllocationForCandidates(candidateUserIds, groupId, amount,now);
    return { allocationResult: fallbackResult, candidateUserIds };
}
