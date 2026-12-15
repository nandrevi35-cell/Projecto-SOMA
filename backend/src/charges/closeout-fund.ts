import { fromCents, toCents } from '../common/money';

/**
 * Fondo del cierre (docs/fondo-del-cierre.md): con el cierre aprobado, lo que le toca a cada socio
 * (cuotas, agasajo, interés…) es su fondo. La administración descuenta de él para pagar valores
 * pendientes y transfiere el resto. Aquí, lo puro: qué se paga y cuánto.
 */

/** Lo que se puede pagar con el fondo. Cuotas, agasajo y ahorro extra no: son ahorro, y pagarlos
 * después de aprobar no aumenta lo que el cierre ya congeló (el socio perdería ese dinero). */
export const FUND_PAYABLE_EXCLUDED = ['fee', 'agasajo', 'extra_savings'] as const;
export const fundPayable = (type: string) => !(FUND_PAYABLE_EXCLUDED as readonly string[]).includes(type);

export interface FundCharge {
    id: string;
    type: string;
    period: string;
    dueDate: string | Date | null;
    /** Saldo de la base todavía sin pagar. */
    pendingBase: number;
    /** Multa al día. */
    fine: number;
}

export interface FundPlanItem { id: string; type: string; period: string; amount: number; fine: number }

/**
 * Llena los cargos del más antiguo al más nuevo hasta donde alcance el fondo. Cada cargo se paga
 * con su multa al día; si el último no alcanza, primero la multa y luego lo que se pueda de la
 * base (queda parcial). Centavos enteros: nunca se paga más de lo que hay ni de lo que se debe.
 */
export function planFundDebit(charges: FundCharge[], availableCents: number): { items: FundPlanItem[]; total: number; owed: number } {
    const ordered = [...charges].sort((a, b) =>
        String(a.dueDate ?? '').localeCompare(String(b.dueDate ?? '')) || a.period.localeCompare(b.period));
    let left = Math.max(0, Math.trunc(availableCents));
    let owed = 0;
    const items: FundPlanItem[] = [];
    for (const charge of ordered) {
        const fine = Math.max(0, toCents(charge.fine));
        const base = Math.max(0, toCents(charge.pendingBase));
        owed += fine + base;
        if (left <= 0 || fine + base <= 0) continue;
        const finePart = Math.min(left, fine);
        const basePart = Math.min(left - finePart, base);
        if (finePart + basePart <= 0) continue;
        items.push({ id: charge.id, type: charge.type, period: charge.period, amount: fromCents(finePart + basePart), fine: fromCents(finePart) });
        left -= finePart + basePart;
    }
    const totalCents = items.reduce((sum, item) => sum + toCents(item.amount), 0);
    return { items, total: fromCents(totalCents), owed: fromCents(owed) };
}
