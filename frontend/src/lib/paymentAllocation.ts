import { roundMoney } from '@/utils/money';
// Matemática pura del reparto de un pago sobre los cargos de un miembro. Extraída de
// MemberPaymentPanel para poder testearla sin renderizar el componente (~1200 líneas):
// es la lógica crítica que impide sobre-llenar un cargo y terminar cobrando de más.
// Si cambia acá, cambia en un solo lugar testeado.

export const r2 = (n: number): number => roundMoney(n);

export interface ChargeLike {
    amount: number | string;
    paid_amount?: number | string | null;
    fine_amount?: number | string | null;
}

// Máximo que se puede asignar a un cargo: su pendiente REAL (base + multa). Se resta
// fine_amount del paid_amount para no subestimar un cargo cuyo paid_amount es solo multa
// preservada de una liquidación de ahorro (mismo criterio que el backend computeFineBase).
// Si el cargo no se encuentra, se cae al monto propuesto como base (fallbackBase).
export function chargePendingMax(charge: ChargeLike | undefined, fallbackBase: number, fine: number): number {
    const pendingBase = charge
        ? Number(charge.amount) - (Number(charge.paid_amount || 0) - Number(charge.fine_amount || 0))
        : fallbackBase;
    return Math.max(0, pendingBase) + Math.max(0, fine || 0);
}

export interface AllocationProposal {
    chargeId: string;
    amount: number;
    max: number;
}

// Topa cada cargo a su máximo y rebalsa el excedente al siguiente cargo de la lista que
// tenga espacio. Garantiza que ningún cargo reciba más que su pendiente real -- una
// propuesta mal repartida (ej. un pago de préstamo con el capital recibiendo lo que era
// del interés) no puede hacer que el capital se pase de su monto y quede un pago fantasma.
// El sobrante que no cabe en ningún cargo se descarta (no se fuerza a ningún lado).
export function capAndOverflow(proposals: AllocationProposal[]): AllocationProposal[] {
    const out = proposals.map((p) => ({ ...p }));
    let overflow = 0;
    for (const p of out) {
        const capped = Math.min(p.amount, p.max);
        overflow += p.amount - capped;
        p.amount = capped;
    }
    for (const p of out) {
        if (overflow <= 0.001) break;
        const room = p.max - p.amount;
        if (room > 0.001) {
            const add = Math.min(room, overflow);
            p.amount = r2(p.amount + add);
            overflow = r2(overflow - add);
        }
    }
    return out;
}

export interface PendingChargePart {
    id: string;
    pendingBase: number;
    fine: number;
}

export interface DistributedChargePayment {
    id: string;
    amount: number;
    fine: number;
}

// Una fila acumulada de la interfaz representa varios cargos reales. Reparte únicamente
// el valor que el administrador asignó a esa fila, en orden, sin convertir un abono
// parcial en el pago completo de todos los cargos incluidos. La multa se paga después
// de cubrir la base del cargo correspondiente.
export function distributeVirtualAllocation(
    budget: number,
    charges: PendingChargePart[],
): DistributedChargePayment[] {
    let remaining = r2(Math.max(0, budget));
    const distributed: DistributedChargePayment[] = [];

    for (const charge of charges) {
        if (remaining <= 0) break;
        const pendingBase = r2(Math.max(0, Number(charge.pendingBase) || 0));
        const pendingFine = r2(Math.max(0, Number(charge.fine) || 0));
        const amount = r2(Math.min(remaining, pendingBase + pendingFine));
        if (amount <= 0) continue;

        distributed.push({
            id: charge.id,
            amount,
            fine: r2(Math.max(0, Math.min(pendingFine, amount - pendingBase))),
        });
        remaining = r2(remaining - amount);
    }

    return distributed;
}
