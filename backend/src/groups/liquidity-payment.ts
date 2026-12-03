import { fromCents, toCents } from '../common/money';

/** Un egreso tal como sale de `liquidity_movements`. */
export interface PendingMovement {
    id: string;
    amount: number | string;
    paid_amount: number | string;
    date: string | Date;
    created_at?: string | Date | null;
}

export interface MovementShare {
    id: string;
    /** Lo que este pago le abona al egreso. */
    amount: number;
    /** Lo que el egreso queda debiendo después del abono. */
    remaining: number;
}

export interface LiquidityPaymentPlan {
    shares: MovementShare[];
    /** Lo que se abona en total. */
    applied: number;
    /** Lo que se debía en total antes del pago. */
    pending: number;
    /** Lo que el monto pedido pasa de lo pendiente (0 si alcanza o sobra deuda). */
    excess: number;
}

const time = (value: string | Date | null | undefined) => (value ? new Date(value).getTime() : 0);

/**
 * Reparte un pago sobre varios egresos de la misma persona (Detalle de Capital): primero el más
 * antiguo, hasta cubrirlo, y el resto al siguiente. Sin monto (o 0) paga todo lo pendiente.
 * Todo en centavos. Copia en frontend/src/lib/liquidityPayment.ts (la vista previa del modal);
 * el backend es el que decide y vuelve a calcular con los saldos bloqueados.
 */
export function distributeLiquidityPayment(movements: PendingMovement[], amount: number): LiquidityPaymentPlan {
    const ordered = [...movements].sort((a, b) =>
        time(a.date) - time(b.date) || time(a.created_at) - time(b.created_at) || a.id.localeCompare(b.id));
    const owed = ordered.map((m) => Math.max(0, toCents(m.amount) - toCents(m.paid_amount)));
    const pendingCents = owed.reduce((sum, c) => sum + c, 0);
    const wanted = amount > 0 ? toCents(amount) : pendingCents;
    let left = Math.min(wanted, pendingCents);
    const shares: MovementShare[] = [];
    ordered.forEach((m, i) => {
        if (left <= 0 || owed[i] <= 0) return;
        const take = Math.min(left, owed[i]);
        left -= take;
        shares.push({ id: m.id, amount: fromCents(take), remaining: fromCents(owed[i] - take) });
    });
    const appliedCents = Math.min(wanted, pendingCents);
    return {
        shares,
        applied: fromCents(appliedCents),
        pending: fromCents(pendingCents),
        excess: fromCents(Math.max(0, wanted - pendingCents)),
    };
}
